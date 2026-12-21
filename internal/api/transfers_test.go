package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/dibin/tdrive/internal/auth"
	"github.com/dibin/tdrive/internal/database"
)

func TestTransferListFilteringSummaryAndSegments(t *testing.T) {
	server, db, user := downloadTestServer(t)
	server.progress = newLiveUploadProgress()
	server.downloadRates = newLiveRates()
	ctx := context.Background()

	// Create a multi-segment file so the download job can resolve segmentCount.
	file := database.File{
		ID:           database.NewID(),
		Name:         "movie.mkv",
		Size:         6 << 30,
		MIME:         "video/x-matroska",
		SegmentSize:  2 << 30,
		SegmentCount: 3,
		Status:       database.StatusComplete,
		OwnerID:      user.ID,
	}
	if err := db.InsertFile(ctx, file); err != nil {
		t.Fatalf("InsertFile: %v", err)
	}

	// 1) Queued upload (pending) from VPS local
	upPending := database.UploadJob{
		ID:           database.NewID(),
		UserID:       user.ID,
		Name:         "queued-local.bin",
		TotalSize:    2 << 20,
		SegmentSize:  2 << 20,
		SegmentCount: 1,
		DoneMask:     database.NewMask(1),
		Status:       database.JobPending,
		Source:       "local",
	}
	if err := db.InsertJob(ctx, upPending); err != nil {
		t.Fatalf("InsertJob(pending): %v", err)
	}

	// 2) Completed upload from custom plugin source
	upDone := database.UploadJob{
		ID:            database.NewID(),
		UserID:        user.ID,
		Name:          "synced-plugin.tar",
		TotalSize:     4 << 20,
		SegmentSize:   4 << 20,
		SegmentCount:  1,
		DoneMask:      database.MaskSet(database.NewMask(1), 1),
		UploadedBytes: 4 << 20,
		Status:        database.JobComplete,
		Source:        "custom-sync",
	}
	if err := db.InsertJob(ctx, upDone); err != nil {
		t.Fatalf("InsertJob(done): %v", err)
	}

	// 3) Ready staged download linked to the 3-segment file
	dlStaged := database.DownloadJob{
		ID:              database.NewID(),
		UserID:          user.ID,
		FileID:          file.ID,
		Name:            file.Name,
		TotalSize:       file.Size,
		DownloadedBytes: file.Size,
		Mode:            database.DownloadStaged,
		Status:          database.DownloadReady,
	}
	if err := db.InsertDownload(ctx, dlStaged); err != nil {
		t.Fatalf("InsertDownload(staged): %v", err)
	}

	// 4) Running direct download
	dlRunning := database.DownloadJob{
		ID:        database.NewID(),
		UserID:    user.ID,
		FileID:    file.ID,
		Name:      "active-direct.mkv",
		TotalSize: 10 << 20,
		Mode:      database.DownloadDirect,
		Status:    database.DownloadRunning,
	}
	if err := db.InsertDownload(ctx, dlRunning); err != nil {
		t.Fatalf("InsertDownload(running): %v", err)
	}

	queryList := func(rawQuery string) transferListBody {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/transfers"+rawQuery, nil)
		req = req.WithContext(auth.WithUser(req.Context(), user))
		rec := httptest.NewRecorder()
		server.handleListTransfers(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /transfers%s = %d: %s", rawQuery, rec.Code, rec.Body.String())
		}
		var out transferListBody
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		return out
	}

	// Unfiltered list: active first, segmentCount on downloads, full summary.
	all := queryList("")
	if all.Total != 4 {
		t.Fatalf("total = %d, want 4", all.Total)
	}
	if !all.Transfers[0].Active || !all.Transfers[1].Active {
		t.Fatalf("expected first 2 rows to be active, got %+v %+v", all.Transfers[0], all.Transfers[1])
	}
	if all.Summary.ActiveCount != 2 || all.Summary.ActiveUploads != 1 || all.Summary.ActiveDownloads != 1 {
		t.Fatalf("unexpected summary active counts: %+v", all.Summary)
	}
	if all.Summary.CompletedToday != 2 {
		t.Fatalf("completedToday = %d, want 2", all.Summary.CompletedToday)
	}
	var foundStagedSegs int
	for _, row := range all.Transfers {
		if row.ID == dlStaged.ID {
			foundStagedSegs = row.SegmentCount
		}
	}
	if foundStagedSegs != 3 {
		t.Fatalf("staged download segmentCount = %d, want 3", foundStagedSegs)
	}

	// status=running expands to include pending upload + running download.
	running := queryList("?status=running")
	if running.Total != 2 {
		t.Fatalf("status=running total = %d, want 2", running.Total)
	}
	// Summary must remain unfiltered even when status=failed yields 0 rows.
	failed := queryList("?status=failed")
	if failed.Total != 0 {
		t.Fatalf("status=failed total = %d, want 0", failed.Total)
	}
	if failed.Summary.ActiveCount != 2 || failed.Summary.TotalFinished != 2 {
		t.Fatalf("summary drifted under filter: %+v", failed.Summary)
	}

	// source=staged returns ONLY the staged download, never uploads or direct downloads.
	stagedOnly := queryList("?source=staged")
	if stagedOnly.Total != 1 || stagedOnly.Transfers[0].ID != dlStaged.ID {
		t.Fatalf("source=staged got %+v", stagedOnly.Transfers)
	}

	// source=custom-sync (arbitrary plugin source) returns ONLY that upload, never downloads.
	pluginOnly := queryList("?source=custom-sync")
	if pluginOnly.Total != 1 || pluginOnly.Transfers[0].ID != upDone.ID {
		t.Fatalf("source=custom-sync got %+v", pluginOnly.Transfers)
	}

	// Dedicated lightweight summary endpoint.
	req := httptest.NewRequest(http.MethodGet, "/transfers/summary", nil)
	req = req.WithContext(auth.WithUser(req.Context(), user))
	rec := httptest.NewRecorder()
	server.handleTransferSummary(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /transfers/summary = %d: %s", rec.Code, rec.Body.String())
	}
	var summary transferSummaryBody
	if err := json.Unmarshal(rec.Body.Bytes(), &summary); err != nil {
		t.Fatalf("unmarshal summary: %v", err)
	}
	if summary.ActiveCount != 2 || summary.TotalFinished != 2 {
		t.Fatalf("summary endpoint returned %+v", summary)
	}
	_ = time.Now()
}
