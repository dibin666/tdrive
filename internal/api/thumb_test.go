package api

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"go.uber.org/zap"

	"github.com/dibin/tdrive/internal/auth"
	"github.com/dibin/tdrive/internal/config"
	"github.com/dibin/tdrive/internal/database"
	"github.com/dibin/tdrive/internal/drive"
	"github.com/dibin/tdrive/internal/events"
)

func TestEncodeThumbnailResizesJPEGAndRespectsEXIF(t *testing.T) {
	// 800x400 image: top-left quadrant red, bottom-right blue.
	src := image.NewNRGBA(image.Rect(0, 0, 800, 400))
	for y := 0; y < 400; y++ {
		for x := 0; x < 800; x++ {
			if x < 400 && y < 200 {
				src.SetNRGBA(x, y, color.NRGBA{R: 220, G: 30, B: 30, A: 255})
			} else {
				src.SetNRGBA(x, y, color.NRGBA{R: 20, G: 80, B: 220, A: 255})
			}
		}
	}

	var raw bytes.Buffer
	if err := jpeg.Encode(&raw, src, &jpeg.Options{Quality: 95}); err != nil {
		t.Fatalf("jpeg.Encode: %v", err)
	}
	withExif := injectExifOrientation(raw.Bytes(), 6) // 90 deg CW

	encoded, ext, ctype, err := encodeThumbnail(withExif, "photo.jpg", "image/jpeg", 200)
	if err != nil {
		t.Fatalf("encodeThumbnail: %v", err)
	}
	if ext != ".jpg" || ctype != "image/jpeg" {
		t.Fatalf("got (%q, %q), want (.jpg, image/jpeg)", ext, ctype)
	}

	decoded, _, err := image.Decode(bytes.NewReader(encoded))
	if err != nil {
		t.Fatalf("decode thumbnail: %v", err)
	}
	// 800x400 downscaled to 200x100, then rotated 90 CW -> 100x200.
	if got := decoded.Bounds().Size(); got != image.Pt(100, 200) {
		t.Fatalf("thumbnail dimensions = %v, want 100x200", got)
	}
	// Original top-left (red) rotates 90 CW to top-right.
	r, g, b, _ := decoded.At(85, 25).RGBA()
	if r <= b || r <= g {
		t.Fatalf("expected rotated top-right pixel to be red, got rgba(%d,%d,%d)", r>>8, g>>8, b>>8)
	}
}

func TestEncodeThumbnailPreservesPNGTransparency(t *testing.T) {
	src := image.NewNRGBA(image.Rect(0, 0, 500, 500))
	for y := 100; y < 400; y++ {
		for x := 100; x < 400; x++ {
			src.SetNRGBA(x, y, color.NRGBA{R: 40, G: 180, B: 90, A: 255})
		}
	}
	var raw bytes.Buffer
	if err := png.Encode(&raw, src); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}

	encoded, ext, ctype, err := encodeThumbnail(raw.Bytes(), "logo.png", "image/png", 200)
	if err != nil {
		t.Fatalf("encodeThumbnail: %v", err)
	}
	if ext != ".png" || ctype != "image/png" {
		t.Fatalf("got (%q, %q), want (.png, image/png)", ext, ctype)
	}
	decoded, _, err := image.Decode(bytes.NewReader(encoded))
	if err != nil {
		t.Fatalf("decode png thumbnail: %v", err)
	}
	if got := decoded.Bounds().Size(); got != image.Pt(200, 200) {
		t.Fatalf("png thumbnail dimensions = %v, want 200x200", got)
	}
	_, _, _, a := decoded.At(5, 5).RGBA()
	if a != 0 {
		t.Fatalf("expected corner alpha 0, got %d", a)
	}
}

func TestHandleListPopulatesThumbURLForImages(t *testing.T) {
	dir := t.TempDir()
	db, err := database.Open(context.Background(), filepath.Join(dir, "thumb.db"))
	if err != nil {
		t.Fatalf("database.Open: %v", err)
	}
	t.Cleanup(func() { db.Close() })

	cfg := &config.Config{
		Server: config.Server{DataDir: dir},
		Auth:   config.Auth{AccessTTL: time.Minute, RefreshTTL: time.Hour},
	}
	authSvc, err := auth.New(context.Background(), cfg, db)
	if err != nil {
		t.Fatalf("auth.New: %v", err)
	}
	driveSvc := drive.New(cfg, db, nil, zap.NewNop())
	srv := &Server{
		cfg: cfg, db: db, auth: authSvc, drive: driveSvc,
		events: events.NewBroker(), log: zap.NewNop(),
		thumbSem: make(chan struct{}, 2),
	}

	imgID := database.NewID()
	vidID := database.NewID()
	for _, f := range []database.File{
		{ID: imgID, Name: "sunset.jpg", Size: 1234, MIME: "image/jpeg", SegmentSize: 1234, SegmentCount: 1, Status: database.StatusComplete},
		{ID: vidID, Name: "clip.mp4", Size: 5678, MIME: "video/mp4", SegmentSize: 5678, SegmentCount: 1, Status: database.StatusComplete},
	} {
		if err := db.InsertFile(context.Background(), f); err != nil {
			t.Fatalf("InsertFile %q: %v", f.Name, err)
		}
	}

	req := httptest.NewRequest(http.MethodGet, "/fs/list?path=/", nil)
	req = req.WithContext(auth.WithUser(req.Context(), database.User{ID: "u1", Role: database.RoleAdmin}))
	rec := httptest.NewRecorder()
	srv.handleList(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("handleList status = %d, want 200: %s", rec.Code, rec.Body.String())
	}

	var body listBody
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("Unmarshal: %v", err)
	}
	var imgEntry, vidEntry *drive.Entry
	for i := range body.Entries {
		switch body.Entries[i].ID {
		case imgID:
			imgEntry = &body.Entries[i]
		case vidID:
			vidEntry = &body.Entries[i]
		}
	}
	if imgEntry == nil || !strings.HasPrefix(imgEntry.ThumbURL, "/api/files/"+imgID+"/thumb?t=") {
		t.Fatalf("expected image thumbUrl, got %+v", imgEntry)
	}
	if vidEntry == nil || vidEntry.ThumbURL != "" {
		t.Fatalf("expected video thumbUrl empty, got %+v", vidEntry)
	}

	// Verify cached thumbnail serving and ETag 304 behavior.
	cacheDir := filepath.Join(dir, "thumbs")
	if err := os.MkdirAll(cacheDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	if err := os.WriteFile(filepath.Join(cacheDir, imgID+".jpg"), []byte("fakejpeg"), 0o600); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}

	thumbReq := httptest.NewRequest(http.MethodGet, imgEntry.ThumbURL, nil)
	rctx := chi.NewRouteContext()
	rctx.URLParams.Add("id", imgID)
	thumbReq = thumbReq.WithContext(context.WithValue(thumbReq.Context(), chi.RouteCtxKey, rctx))
	thumbRec := httptest.NewRecorder()
	srv.requireFileAccess(http.HandlerFunc(srv.handleThumb)).ServeHTTP(thumbRec, thumbReq)
	if thumbRec.Code != http.StatusOK {
		t.Fatalf("handleThumb status = %d, want 200: %s", thumbRec.Code, thumbRec.Body.String())
	}
	if ct := thumbRec.Header().Get("Content-Type"); ct != "image/jpeg" {
		t.Fatalf("Content-Type = %q, want image/jpeg", ct)
	}
	etag := thumbRec.Header().Get("ETag")
	if etag == "" {
		t.Fatalf("expected non-empty ETag")
	}

	notModReq := httptest.NewRequest(http.MethodGet, imgEntry.ThumbURL, nil)
	notModReq.Header.Set("If-None-Match", etag)
	notModCtx := chi.NewRouteContext()
	notModCtx.URLParams.Add("id", imgID)
	notModReq = notModReq.WithContext(context.WithValue(notModReq.Context(), chi.RouteCtxKey, notModCtx))
	notModRec := httptest.NewRecorder()
	srv.requireFileAccess(http.HandlerFunc(srv.handleThumb)).ServeHTTP(notModRec, notModReq)
	if notModRec.Code != http.StatusNotModified {
		t.Fatalf("conditional handleThumb status = %d, want 304", notModRec.Code)
	}
}

func TestGuessMIMEMultimedia(t *testing.T) {
	cases := map[string]string{
		"movie.mp4":  "video/mp4",
		"clip.webm":  "video/webm",
		"phone.mov":  "video/quicktime",
		"photo.webp": "image/webp",
		"icon.svg":   "image/svg+xml",
		"song.mp3":   "audio/mpeg",
	}
	for name, want := range cases {
		if got := drive.GuessMIME(name); got != want {
			t.Fatalf("GuessMIME(%q) = %q, want %q", name, got, want)
		}
	}
}

// injectExifOrientation inserts a minimal APP1 EXIF segment carrying the given
// orientation value immediately after the JPEG SOI marker.
func injectExifOrientation(jpegBytes []byte, orientation uint16) []byte {
	var tiff bytes.Buffer
	tiff.WriteString("II")
	_ = binary.Write(&tiff, binary.LittleEndian, uint16(42))
	_ = binary.Write(&tiff, binary.LittleEndian, uint32(8))  // IFD0 offset
	_ = binary.Write(&tiff, binary.LittleEndian, uint16(1))  // 1 entry
	_ = binary.Write(&tiff, binary.LittleEndian, uint16(0x0112))
	_ = binary.Write(&tiff, binary.LittleEndian, uint16(3)) // SHORT
	_ = binary.Write(&tiff, binary.LittleEndian, uint32(1)) // count
	_ = binary.Write(&tiff, binary.LittleEndian, orientation)
	_ = binary.Write(&tiff, binary.LittleEndian, uint16(0)) // padding
	_ = binary.Write(&tiff, binary.LittleEndian, uint32(0)) // next IFD

	payload := append([]byte("Exif\x00\x00"), tiff.Bytes()...)
	segLen := uint16(len(payload) + 2)

	var out bytes.Buffer
	out.Write(jpegBytes[:2]) // SOI
	out.Write([]byte{0xFF, 0xE1})
	_ = binary.Write(&out, binary.BigEndian, segLen)
	out.Write(payload)
	out.Write(jpegBytes[2:])
	return out.Bytes()
}
