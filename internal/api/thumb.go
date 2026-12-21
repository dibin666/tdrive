package api

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/color"
	_ "image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"go.uber.org/zap"

	"github.com/dibin/tdrive/internal/database"
)

const (
	// thumbMaxDim is the longest edge of a generated grid thumbnail in pixels.
	// 480px stays crisp even when the user scales grid thumbnails up to 280px
	// on high-DPI displays while remaining compact (~15-35 KB JPEG).
	thumbMaxDim = 480

	// thumbMaxSourceBytes caps how much raw image data the server will pull to
	// build a thumbnail, protecting memory and Telegram quota against huge
	// uncompressed bitmaps or misnamed binaries.
	thumbMaxSourceBytes = 50 << 20

	// thumbMaxPassthroughBytes bounds formats Go's stdlib does not decode
	// natively (WebP, AVIF, SVG, BMP, ICO) that are served as-is for the
	// browser to render.
	thumbMaxPassthroughBytes = 8 << 20

	thumbJPEGQuality = 82
	thumbBuildLimit  = 60 * time.Second
)

var (
	errThumbUnsupported = errors.New("thumbnail format is not supported")
	errThumbTooLarge    = errors.New("image is too large to thumbnail")
)

type thumbResult struct {
	data        []byte
	contentType string
}

type cachedThumbSpec struct {
	ext         string
	contentType string
}

var cachedThumbFormats = []cachedThumbSpec{
	{ext: ".jpg", contentType: "image/jpeg"},
	{ext: ".png", contentType: "image/png"},
	{ext: ".webp", contentType: "image/webp"},
	{ext: ".avif", contentType: "image/avif"},
	{ext: ".svg", contentType: "image/svg+xml"},
	{ext: ".bmp", contentType: "image/bmp"},
	{ext: ".ico", contentType: "image/x-icon"},
}

// isThumbableImage reports whether an entry should advertise a thumbnail URL in
// directory listings.
func isThumbableImage(name, mimeType string) bool {
	ext := strings.ToLower(filepath.Ext(name))
	switch ext {
	case ".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".svg", ".bmp", ".ico":
		return true
	}
	lower := strings.ToLower(mimeType)
	return lower == "image/jpeg" ||
		lower == "image/png" ||
		lower == "image/gif" ||
		lower == "image/webp" ||
		lower == "image/avif" ||
		lower == "image/svg+xml" ||
		lower == "image/bmp" ||
		lower == "image/x-icon"
}

func passthroughSpec(name, mimeType string) (cachedThumbSpec, bool) {
	ext := strings.ToLower(filepath.Ext(name))
	switch ext {
	case ".webp":
		return cachedThumbSpec{ext: ".webp", contentType: "image/webp"}, true
	case ".avif":
		return cachedThumbSpec{ext: ".avif", contentType: "image/avif"}, true
	case ".svg":
		return cachedThumbSpec{ext: ".svg", contentType: "image/svg+xml"}, true
	case ".bmp":
		return cachedThumbSpec{ext: ".bmp", contentType: "image/bmp"}, true
	case ".ico":
		return cachedThumbSpec{ext: ".ico", contentType: "image/x-icon"}, true
	}
	switch strings.ToLower(mimeType) {
	case "image/webp":
		return cachedThumbSpec{ext: ".webp", contentType: "image/webp"}, true
	case "image/avif":
		return cachedThumbSpec{ext: ".avif", contentType: "image/avif"}, true
	case "image/svg+xml":
		return cachedThumbSpec{ext: ".svg", contentType: "image/svg+xml"}, true
	case "image/bmp":
		return cachedThumbSpec{ext: ".bmp", contentType: "image/bmp"}, true
	case "image/x-icon":
		return cachedThumbSpec{ext: ".ico", contentType: "image/x-icon"}, true
	}
	return cachedThumbSpec{}, false
}

// handleThumb serves a cached or freshly generated thumbnail for an image file.
//
// Unlike /raw, thumbnail generation acquires a short-lived task slot via
// AcquireDownloadTask rather than a download session with a 15-second grace
// timer, so browsing a folder of photos never starves subsequent thumbnails or
// real downloads.
func (s *Server) handleThumb(w http.ResponseWriter, r *http.Request) {
	file, err := s.db.FileByID(r.Context(), chi.URLParam(r, "id"))
	if err != nil {
		s.fail(w, err, "thumbnail")
		return
	}
	if r.URL.Query().Get("t") == "" {
		if err := s.checkFileAccess(r, file); err != nil {
			s.fail(w, err, "thumbnail")
			return
		}
	}
	if file.Status == database.StatusPending {
		writeError(w, http.StatusConflict, "this file is still uploading")
		return
	}
	if !isThumbableImage(file.Name, file.MIME) {
		writeError(w, http.StatusUnsupportedMediaType, "thumbnail is only available for images")
		return
	}
	if file.Size <= 0 || file.Size > thumbMaxSourceBytes {
		writeError(w, http.StatusRequestEntityTooLarge, "image is too large to thumbnail")
		return
	}

	etag := fmt.Sprintf(`"thumb-%s-%d"`, file.ID, file.Size)
	if match := r.Header.Get("If-None-Match"); match != "" && match == etag {
		w.Header().Set("ETag", etag)
		w.Header().Set("Cache-Control", "private, max-age=604800, immutable")
		w.WriteHeader(http.StatusNotModified)
		return
	}

	if cached, ok := s.readCachedThumb(file.ID); ok {
		writeThumbResponse(w, r, etag, cached)
		return
	}

	// Wait for a thumbnail generation slot using the caller's context so
	// scrolled-away browser tiles release cleanly before doing work.
	sem := s.thumbSemaphore()
	select {
	case sem <- struct{}{}:
		defer func() { <-sem }()
	case <-r.Context().Done():
		return
	}

	// Re-check after waiting: another request may have finished populating the
	// cache while we were queued.
	if cached, ok := s.readCachedThumb(file.ID); ok {
		writeThumbResponse(w, r, etag, cached)
		return
	}

	rawVal, err, _ := s.thumbGroup.Do(file.ID, func() (any, error) {
		buildCtx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), thumbBuildLimit)
		defer cancel()
		return s.buildThumb(buildCtx, r, file)
	})
	if err != nil {
		switch {
		case errors.Is(err, errThumbUnsupported):
			writeError(w, http.StatusUnsupportedMediaType, err.Error())
		case errors.Is(err, errThumbTooLarge):
			writeError(w, http.StatusRequestEntityTooLarge, err.Error())
		default:
			s.fail(w, err, "thumbnail")
		}
		return
	}

	res := rawVal.(thumbResult)
	writeThumbResponse(w, r, etag, res)
}

func writeThumbResponse(w http.ResponseWriter, r *http.Request, etag string, res thumbResult) {
	w.Header().Set("Content-Type", res.contentType)
	w.Header().Set("Content-Length", strconv.Itoa(len(res.data)))
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "private, max-age=604800, immutable")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	// Sandbox prevents scripts inside passthrough SVGs from ever executing if
	// someone opens a thumbnail URL directly in a browser tab.
	w.Header().Set("Content-Security-Policy", "sandbox")
	if r.Method == http.MethodHead {
		w.WriteHeader(http.StatusOK)
		return
	}
	_, _ = w.Write(res.data)
}

func (s *Server) thumbSemaphore() chan struct{} {
	if s.thumbSem != nil {
		return s.thumbSem
	}
	return make(chan struct{}, 4)
}

func (s *Server) thumbDir() string {
	if s.cfg == nil || s.cfg.Server.DataDir == "" {
		return ""
	}
	return filepath.Join(s.cfg.Server.DataDir, "thumbs")
}

func safeThumbID(id string) bool {
	if id == "" || id == "." || id == ".." {
		return false
	}
	return filepath.Base(id) == id && !strings.ContainsAny(id, `/\`)
}

func (s *Server) readCachedThumb(fileID string) (thumbResult, bool) {
	dir := s.thumbDir()
	if dir == "" || !safeThumbID(fileID) {
		return thumbResult{}, false
	}
	for _, spec := range cachedThumbFormats {
		data, err := os.ReadFile(filepath.Join(dir, fileID+spec.ext))
		if err == nil && len(data) > 0 {
			return thumbResult{data: data, contentType: spec.contentType}, true
		}
	}
	return thumbResult{}, false
}

func (s *Server) writeCachedThumb(fileID, ext string, data []byte) {
	dir := s.thumbDir()
	if dir == "" || !safeThumbID(fileID) || len(data) == 0 {
		return
	}
	if err := os.MkdirAll(dir, 0o750); err != nil {
		if s.log != nil {
			s.log.Debug("could not create thumbnail cache directory", zap.Error(err))
		}
		return
	}
	tmp, err := os.CreateTemp(dir, fileID+".*.tmp")
	if err != nil {
		return
	}
	tmpName := tmp.Name()
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmpName)
		return
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpName)
		return
	}
	target := filepath.Join(dir, fileID+ext)
	if err := os.Rename(tmpName, target); err != nil {
		_ = os.Remove(tmpName)
	}
}

func (s *Server) buildThumb(ctx context.Context, r *http.Request, file database.File) (thumbResult, error) {
	if cached, ok := s.readCachedThumb(file.ID); ok {
		return cached, nil
	}

	raw, err := s.readThumbSource(ctx, r, file)
	if err != nil {
		return thumbResult{}, err
	}

	encoded, ext, contentType, err := encodeThumbnail(raw, file.Name, file.MIME, thumbMaxDim)
	if err != nil {
		return thumbResult{}, err
	}
	s.writeCachedThumb(file.ID, ext, encoded)
	return thumbResult{data: encoded, contentType: contentType}, nil
}

func (s *Server) readThumbSource(ctx context.Context, r *http.Request, file database.File) ([]byte, error) {
	// Prefer a ready local staged copy so thumbnails never hit Telegram twice.
	if path, ok := s.stagedCopy(r, file); ok {
		f, err := os.Open(path)
		if err == nil {
			defer f.Close()
			data, readErr := readBounded(f, thumbMaxSourceBytes)
			if readErr == nil {
				return data, nil
			}
		}
	}

	account, release, err := s.drive.AcquireDownloadTask(ctx, "", file.Size)
	if err != nil {
		return nil, err
	}
	defer release()

	reader, err := s.drive.OpenFile(ctx, file, account)
	if err != nil {
		return nil, err
	}
	defer reader.Close()

	return readBounded(reader, thumbMaxSourceBytes)
}

func readBounded(r io.Reader, limit int64) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(r, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, errThumbTooLarge
	}
	return data, nil
}

// encodeThumbnail decodes standard image formats, resizes to fit maxDim while
// respecting JPEG EXIF orientation, and falls back to bounded passthrough for
// browser-native formats Go's stdlib does not decode (WebP, AVIF, SVG, BMP, ICO).
func encodeThumbnail(raw []byte, name, mimeType string, maxDim int) ([]byte, string, string, error) {
	img, format, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		if spec, ok := passthroughSpec(name, mimeType); ok {
			if len(raw) > thumbMaxPassthroughBytes {
				return nil, "", "", errThumbTooLarge
			}
			return raw, spec.ext, spec.contentType, nil
		}
		return nil, "", "", errThumbUnsupported
	}

	resized := resizeToFit(img, maxDim)
	if format == "jpeg" {
		if orientation := jpegExifOrientation(raw); orientation > 1 {
			resized = applyOrientation(resized, orientation)
		}
	}

	var buf bytes.Buffer
	if hasTransparency(resized) {
		if err := png.Encode(&buf, resized); err != nil {
			return nil, "", "", err
		}
		return buf.Bytes(), ".png", "image/png", nil
	}
	if err := jpeg.Encode(&buf, resized, &jpeg.Options{Quality: thumbJPEGQuality}); err != nil {
		return nil, "", "", err
	}
	return buf.Bytes(), ".jpg", "image/jpeg", nil
}

// resizeToFit downscales img so its longest side is at most maxDim using an
// area-averaging box filter (pure Go, zero external dependencies). Small images
// are converted into a compact NRGBA copy without upscaling.
func resizeToFit(src image.Image, maxDim int) *image.NRGBA {
	b := src.Bounds()
	sw, sh := b.Dx(), b.Dy()
	if sw <= 0 || sh <= 0 {
		return image.NewNRGBA(image.Rect(0, 0, 1, 1))
	}

	dw, dh := sw, sh
	if maxDim > 0 && (sw > maxDim || sh > maxDim) {
		if sw >= sh {
			dw = maxDim
			dh = max(1, (sh*maxDim+sw/2)/sw)
		} else {
			dh = maxDim
			dw = max(1, (sw*maxDim+sh/2)/sh)
		}
	}

	dst := image.NewNRGBA(image.Rect(0, 0, dw, dh))
	if dw == sw && dh == sh {
		for y := 0; y < sh; y++ {
			for x := 0; x < sw; x++ {
				dst.Set(x, y, src.At(b.Min.X+x, b.Min.Y+y))
			}
		}
		return dst
	}

	scaleX := float64(sw) / float64(dw)
	scaleY := float64(sh) / float64(dh)

	// Convert source once to NRGBA for fast flat-slice indexing during box
	// averaging (avoids interface boxing per sample).
	srcNRGBA := toNRGBA(src)
	sPix := srcNRGBA.Pix
	sStride := srcNRGBA.Stride

	for dy := 0; dy < dh; dy++ {
		sy0 := int(float64(dy) * scaleY)
		sy1 := int(float64(dy+1) * scaleY)
		if sy1 <= sy0 {
			sy1 = sy0 + 1
		}
		if sy1 > sh {
			sy1 = sh
		}
		for dx := 0; dx < dw; dx++ {
			sx0 := int(float64(dx) * scaleX)
			sx1 := int(float64(dx+1) * scaleX)
			if sx1 <= sx0 {
				sx1 = sx0 + 1
			}
			if sx1 > sw {
				sx1 = sw
			}

			var rSum, gSum, bSum, aSum, count uint64
			for sy := sy0; sy < sy1; sy++ {
				rowOff := sy * sStride
				for sx := sx0; sx < sx1; sx++ {
					off := rowOff + sx*4
					a := uint64(sPix[off+3])
					rSum += uint64(sPix[off]) * a
					gSum += uint64(sPix[off+1]) * a
					bSum += uint64(sPix[off+2]) * a
					aSum += a
					count++
				}
			}
			dOff := dy*dst.Stride + dx*4
			if aSum > 0 {
				dst.Pix[dOff] = uint8(rSum / aSum)
				dst.Pix[dOff+1] = uint8(gSum / aSum)
				dst.Pix[dOff+2] = uint8(bSum / aSum)
				dst.Pix[dOff+3] = uint8(aSum / count)
			}
		}
	}
	return dst
}

func toNRGBA(src image.Image) *image.NRGBA {
	b := src.Bounds()
	if nrgba, ok := src.(*image.NRGBA); ok && b.Min.X == 0 && b.Min.Y == 0 {
		return nrgba
	}
	w, h := b.Dx(), b.Dy()
	out := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			c := color.NRGBAModel.Convert(src.At(b.Min.X+x, b.Min.Y+y)).(color.NRGBA)
			off := y*out.Stride + x*4
			out.Pix[off] = c.R
			out.Pix[off+1] = c.G
			out.Pix[off+2] = c.B
			out.Pix[off+3] = c.A
		}
	}
	return out
}

func hasTransparency(img *image.NRGBA) bool {
	w, h := img.Bounds().Dx(), img.Bounds().Dy()
	for y := 0; y < h; y++ {
		row := img.Pix[y*img.Stride : y*img.Stride+w*4]
		for x := 3; x < len(row); x += 4 {
			if row[x] < 255 {
				return true
			}
		}
	}
	return false
}

// jpegExifOrientation extracts the EXIF orientation tag (1..8) from a JPEG byte
// stream, returning 1 when absent or unreadable.
func jpegExifOrientation(data []byte) int {
	if len(data) < 4 || data[0] != 0xFF || data[1] != 0xD8 {
		return 1
	}
	i := 2
	for i+4 <= len(data) {
		if data[i] != 0xFF {
			return 1
		}
		// Skip fill 0xFF bytes.
		for i < len(data) && data[i] == 0xFF {
			i++
		}
		if i >= len(data) {
			return 1
		}
		marker := data[i]
		i++
		if marker == 0xD9 || marker == 0xDA { // EOI or SOS
			return 1
		}
		if marker >= 0xD0 && marker <= 0xD7 { // RSTn
			continue
		}
		if i+2 > len(data) {
			return 1
		}
		segLen := int(binary.BigEndian.Uint16(data[i : i+2]))
		if segLen < 2 || i+segLen > len(data) {
			return 1
		}
		if marker == 0xE1 { // APP1
			payload := data[i+2 : i+segLen]
			if orient := parseExifOrientation(payload); orient > 0 {
				return orient
			}
		}
		i += segLen
	}
	return 1
}

func parseExifOrientation(payload []byte) int {
	if len(payload) < 14 || string(payload[:6]) != "Exif\x00\x00" {
		return 0
	}
	tiff := payload[6:]
	var bo binary.ByteOrder
	switch string(tiff[:2]) {
	case "II":
		bo = binary.LittleEndian
	case "MM":
		bo = binary.BigEndian
	default:
		return 0
	}
	if bo.Uint16(tiff[2:4]) != 42 {
		return 0
	}
	ifdOff := int(bo.Uint32(tiff[4:8]))
	if ifdOff < 8 || ifdOff+2 > len(tiff) {
		return 0
	}
	entries := int(bo.Uint16(tiff[ifdOff : ifdOff+2]))
	pos := ifdOff + 2
	for j := 0; j < entries && pos+12 <= len(tiff); j++ {
		tag := bo.Uint16(tiff[pos : pos+2])
		if tag == 0x0112 { // Orientation
			typ := bo.Uint16(tiff[pos+2 : pos+4])
			cnt := bo.Uint32(tiff[pos+4 : pos+8])
			if typ == 3 && cnt >= 1 { // SHORT
				val := int(bo.Uint16(tiff[pos+8 : pos+10]))
				if val >= 1 && val <= 8 {
					return val
				}
			}
			return 0
		}
		pos += 12
	}
	return 0
}

func applyOrientation(src *image.NRGBA, orientation int) *image.NRGBA {
	w, h := src.Bounds().Dx(), src.Bounds().Dy()
	var dst *image.NRGBA
	if orientation >= 5 && orientation <= 8 {
		dst = image.NewNRGBA(image.Rect(0, 0, h, w))
	} else {
		dst = image.NewNRGBA(image.Rect(0, 0, w, h))
	}

	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			var dx, dy int
			switch orientation {
			case 2: // flip horizontal
				dx, dy = w-1-x, y
			case 3: // rotate 180
				dx, dy = w-1-x, h-1-y
			case 4: // flip vertical
				dx, dy = x, h-1-y
			case 5: // transpose
				dx, dy = y, x
			case 6: // rotate 90 CW
				dx, dy = h-1-y, x
			case 7: // transverse
				dx, dy = h-1-y, w-1-x
			case 8: // rotate 270 CW (90 CCW)
				dx, dy = y, w-1-x
			default:
				dx, dy = x, y
			}
			sOff := y*src.Stride + x*4
			dOff := dy*dst.Stride + dx*4
			copy(dst.Pix[dOff:dOff+4], src.Pix[sOff:sOff+4])
		}
	}
	return dst
}
