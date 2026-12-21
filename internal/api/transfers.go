package api

import (
	"context"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/dibin/tdrive/internal/database"
)

// The transfer panel shows one list. Uploads and downloads are stored apart
// because their state machines have nothing in common, but a person watching
// their transfers does not care which table a row came from — they care what
// is moving, how fast, and what happened to the thing they started an hour
// ago. So the filtering, summary, date range and deletion all operate on the
// merged view on the server.

// uploadJobBody is the wire shape of an upload, aligned field-for-field with
// downloadJobBody wherever the two mean the same thing.
type uploadJobBody struct {
	ID            string `json:"id"`
	Kind          string `json:"kind"`
	FileID        string `json:"fileId,omitempty"`
	DirID         string `json:"dirId,omitempty"`
	Name          string `json:"name"`
	TotalSize     int64  `json:"totalSize"`
	SegmentSize   int64  `json:"segmentSize"`
	SegmentCount  int    `json:"segmentCount"`
	UploadedBytes int64  `json:"uploadedBytes"`
	Status        string `json:"status"`
	Error         string `json:"error,omitempty"`
	Source        string `json:"source,omitempty"`
	SourceURL     string `json:"sourceUrl,omitempty"`
	CreatedAt     int64  `json:"createdAt"`
	UpdatedAt     int64  `json:"updatedAt"`
	StartedAt     int64  `json:"startedAt,omitempty"`
	FinishedAt    int64  `json:"finishedAt,omitempty"`
	AvgSpeed      float64 `json:"avgSpeed,omitempty"`
	Speed         float64 `json:"speed,omitempty"`
}

func uploadBody(job database.UploadJob) uploadJobBody {
	body := uploadJobBody{
		ID:            job.ID,
		Kind:          "upload",
		FileID:        job.FileID,
		DirID:         job.DirID,
		Name:          job.Name,
		TotalSize:     job.TotalSize,
		SegmentSize:   job.SegmentSize,
		SegmentCount:  job.SegmentCount,
		UploadedBytes: job.UploadedBytes,
		Status:        string(job.Status),
		Error:         job.Error,
		Source:        job.Source,
		SourceURL:     job.SourceURL,
		CreatedAt:     job.CreatedAt.UnixMilli(),
		UpdatedAt:     job.UpdatedAt.UnixMilli(),
		AvgSpeed: averageSpeed(job.UploadedBytes, job.StartedAt,
			measuredUntil(job.FinishedAt, job.Status == database.JobPending || job.Status == database.JobRunning)),
	}
	if !job.StartedAt.IsZero() {
		body.StartedAt = job.StartedAt.UnixMilli()
	}
	if !job.FinishedAt.IsZero() {
		body.FinishedAt = job.FinishedAt.UnixMilli()
	}
	return body
}

// transferRow is one entry of the merged list. Normalized flat fields sit at
// the top level so the UI can render uploads and downloads uniformly without
// branching, while Upload and Download remain populated for full compatibility.
type transferRow struct {
	ID           string  `json:"id"`
	Kind         string  `json:"kind"`
	Name         string  `json:"name"`
	Status       string  `json:"status"`
	Active       bool    `json:"active"`
	TotalSize    int64   `json:"totalSize"`
	DoneBytes    int64   `json:"doneBytes"`
	Speed        float64 `json:"speed,omitempty"`
	AvgSpeed     float64 `json:"avgSpeed,omitempty"`
	Source       string  `json:"source,omitempty"`
	Mode         string  `json:"mode,omitempty"`
	SegmentCount int     `json:"segmentCount,omitempty"`
	FileID       string  `json:"fileId,omitempty"`
	Error        string  `json:"error,omitempty"`
	URL          string  `json:"url,omitempty"`
	SourceURL    string  `json:"sourceUrl,omitempty"`
	CreatedAt    int64   `json:"createdAt"`
	StartedAt    int64   `json:"startedAt,omitempty"`
	FinishedAt   int64   `json:"finishedAt,omitempty"`

	Upload   *uploadJobBody   `json:"upload,omitempty"`
	Download *downloadJobBody `json:"download,omitempty"`
}

// transferSummaryBody carries server-authoritative aggregate transfer metrics
// computed over the caller's unfiltered transfer scope.
type transferSummaryBody struct {
	ActiveCount     int      `json:"activeCount"`
	ActiveUploads   int      `json:"activeUploads"`
	ActiveDownloads int      `json:"activeDownloads"`
	UploadSpeed     float64  `json:"uploadSpeed"`
	DownloadSpeed   float64  `json:"downloadSpeed"`
	CompletedToday  int      `json:"completedToday"`
	BytesToday      int64    `json:"bytesToday"`
	TotalFinished   int      `json:"totalFinished"`
	Sources         []string `json:"sources"`
}

type transferListBody struct {
	Transfers []transferRow       `json:"transfers"`
	Total     int                 `json:"total"`
	Summary   transferSummaryBody `json:"summary"`
	Sources   []string            `json:"sources"`
}

// transferFilterFrom parses the query string into a database filter.
func (s *Server) transferFilterFrom(r *http.Request) database.TransferFilter {
	query := r.URL.Query()
	user := currentUser(r)

	filter := database.TransferFilter{
		UserID:   user.ID,
		Statuses: splitList(query.Get("status")),
		Sources:  splitList(query.Get("source")),
		Query:    query.Get("q"),
	}
	if user.Role == database.RoleAdmin && query.Get("all") == "1" {
		filter.AllUsers = true
	}
	if v, err := strconv.ParseInt(query.Get("from"), 10, 64); err == nil {
		filter.From = v
	}
	if v, err := strconv.ParseInt(query.Get("to"), 10, 64); err == nil {
		filter.To = v
	}
	if v, err := strconv.Atoi(query.Get("limit")); err == nil {
		filter.Limit = v
	}
	return filter
}

func startOfTodayMS(r *http.Request) int64 {
	if raw := r.URL.Query().Get("todayStart"); raw != "" {
		if parsed, err := strconv.ParseInt(raw, 10, 64); err == nil && parsed > 0 {
			return parsed
		}
	}
	now := time.Now()
	y, m, d := now.Date()
	return time.Date(y, m, d, 0, 0, 0, 0, now.Location()).UnixMilli()
}

func (s *Server) buildTransferSummary(ctx context.Context, userID string, allUsers bool, todayStart int64) (transferSummaryBody, error) {
	stats, err := s.db.TransferSummary(ctx, userID, allUsers, todayStart)
	if err != nil {
		return transferSummaryBody{}, err
	}
	var upSpeed, downSpeed float64
	for _, id := range stats.ActiveUploadIDs {
		upSpeed += s.progress.speed(id)
	}
	for _, id := range stats.ActiveDownloadIDs {
		downSpeed += s.downloadRates.speed(id)
	}
	sources := stats.Sources
	if sources == nil {
		sources = []string{}
	}
	return transferSummaryBody{
		ActiveCount:     stats.ActiveUploads + stats.ActiveDownloads,
		ActiveUploads:   stats.ActiveUploads,
		ActiveDownloads: stats.ActiveDownloads,
		UploadSpeed:     upSpeed,
		DownloadSpeed:   downSpeed,
		CompletedToday:  stats.CompletedToday,
		BytesToday:      stats.BytesToday,
		TotalFinished:   stats.TotalFinished,
		Sources:         sources,
	}, nil
}

// handleTransferSummary returns lightweight real-time transfer counts and rates
// for the sidebar badge and header without pulling full transfer history.
func (s *Server) handleTransferSummary(w http.ResponseWriter, r *http.Request) {
	user := currentUser(r)
	allUsers := user.Role == database.RoleAdmin && r.URL.Query().Get("all") == "1"
	summary, err := s.buildTransferSummary(r.Context(), user.ID, allUsers, startOfTodayMS(r))
	if err != nil {
		s.fail(w, err, "transfer summary")
		return
	}
	writeJSON(w, http.StatusOK, summary)
}

func (s *Server) handleListTransfers(w http.ResponseWriter, r *http.Request) {
	filter := s.transferFilterFrom(r)
	kind := r.URL.Query().Get("kind")

	summary, err := s.buildTransferSummary(r.Context(), filter.UserID, filter.AllUsers, startOfTodayMS(r))
	if err != nil {
		s.fail(w, err, "list transfers")
		return
	}

	rows := make([]transferRow, 0, 64)

	if kind == "" || kind == "upload" {
		uploads, err := s.db.FilterUploads(r.Context(), filter)
		if err != nil {
			s.fail(w, err, "list transfers")
			return
		}
		for i := range uploads {
			s.progress.merge(&uploads[i])
			body := uploadBody(uploads[i])
			body.Speed = s.progress.speed(body.ID)
			active := body.Status == string(database.JobPending) || body.Status == string(database.JobRunning)
			rows = append(rows, transferRow{
				ID:           body.ID,
				Kind:         body.Kind,
				Name:         body.Name,
				Status:       body.Status,
				Active:       active,
				TotalSize:    body.TotalSize,
				DoneBytes:    body.UploadedBytes,
				Speed:        body.Speed,
				AvgSpeed:     body.AvgSpeed,
				Source:       body.Source,
				SegmentCount: body.SegmentCount,
				FileID:       body.FileID,
				Error:        body.Error,
				SourceURL:    body.SourceURL,
				CreatedAt:    body.CreatedAt,
				StartedAt:    body.StartedAt,
				FinishedAt:   body.FinishedAt,
				Upload:       &body,
			})
		}
	}

	if kind == "" || kind == "download" {
		downloads, err := s.db.FilterDownloads(r.Context(), filter)
		if err != nil {
			s.fail(w, err, "list transfers")
			return
		}
		fileIDs := make([]string, 0, len(downloads))
		for _, job := range downloads {
			if job.FileID != "" {
				fileIDs = append(fileIDs, job.FileID)
			}
		}
		segCounts, err := s.db.SegmentCountsForFiles(r.Context(), fileIDs)
		if err != nil {
			s.fail(w, err, "list transfers")
			return
		}
		for _, job := range downloads {
			body := s.downloadBody(job)
			if seg := segCounts[job.FileID]; seg > 0 {
				body.SegmentCount = seg
			}
			active := body.Status == string(database.DownloadPending) || body.Status == string(database.DownloadRunning)
			rows = append(rows, transferRow{
				ID:           body.ID,
				Kind:         body.Kind,
				Name:         body.Name,
				Status:       body.Status,
				Active:       active,
				TotalSize:    body.TotalSize,
				DoneBytes:    body.DownloadedBytes,
				Speed:        body.Speed,
				AvgSpeed:     body.AvgSpeed,
				Source:       body.Mode,
				Mode:         body.Mode,
				SegmentCount: body.SegmentCount,
				FileID:       body.FileID,
				Error:        body.Error,
				URL:          body.URL,
				CreatedAt:    body.CreatedAt,
				StartedAt:    body.StartedAt,
				FinishedAt:   body.FinishedAt,
				Download:     &body,
			})
		}
	}

	// Active transfers rise to the top; finished history stays newest-first.
	sort.SliceStable(rows, func(i, j int) bool {
		if rows[i].Active != rows[j].Active {
			return rows[i].Active
		}
		return rows[i].CreatedAt > rows[j].CreatedAt
	})

	writeJSON(w, http.StatusOK, transferListBody{
		Transfers: rows,
		Total:     len(rows),
		Summary:   summary,
		Sources:   summary.Sources,
	})
}

type deleteTransfersRequest struct {
	IDs      []string `json:"ids,omitempty"`
	Kind     string   `json:"kind,omitempty"`
	Statuses []string `json:"statuses,omitempty"`
	Before   int64    `json:"before,omitempty"`
	All      bool     `json:"all,omitempty"`
}

func (s *Server) handleDeleteTransfers(w http.ResponseWriter, r *http.Request) {
	var req deleteTransfersRequest
	if r.ContentLength > 0 && !decodeJSON(w, r, &req) {
		return
	}

	user := currentUser(r)
	filter := database.TransferFilter{
		UserID:   user.ID,
		Statuses: req.Statuses,
		To:       req.Before,
	}
	if req.All && user.Role == database.RoleAdmin {
		filter.AllUsers = true
	}

	var removed int64
	if req.Kind == "" || req.Kind == "upload" {
		n, err := s.db.DeleteFinishedUploads(r.Context(), filter, req.IDs)
		if err != nil {
			s.fail(w, err, "delete transfers")
			return
		}
		removed += n
	}

	if req.Kind == "" || req.Kind == "download" {
		doomed, err := s.db.FinishedDownloadsToDelete(r.Context(), filter, req.IDs)
		if err != nil {
			s.fail(w, err, "delete transfers")
			return
		}
		for _, job := range doomed {
			if err := s.drive.DeleteStaged(r.Context(), job); err != nil {
				s.fail(w, err, "delete transfers")
				return
			}
			removed++
		}
	}

	s.audit(r, database.AuditTransferDelete, "", fmt.Sprintf("removed=%d", removed))
	writeJSON(w, http.StatusOK, map[string]int64{"removed": removed})
}

func (s *Server) handleDeleteTransfer(w http.ResponseWriter, r *http.Request) {
	kind := chi.URLParam(r, "kind")
	id := chi.URLParam(r, "id")

	user := currentUser(r)
	filter := database.TransferFilter{UserID: user.ID}
	if user.Role == database.RoleAdmin {
		filter.AllUsers = true
	}

	switch kind {
	case "upload":
		n, err := s.db.DeleteFinishedUploads(r.Context(), filter, []string{id})
		if err != nil {
			s.fail(w, err, "delete transfer")
			return
		}
		if n == 0 {
			writeError(w, http.StatusConflict, "仅可删除已结束的传输记录。")
			return
		}
	case "download":
		job, err := s.downloadForUser(r, id)
		if err != nil {
			s.fail(w, err, "delete transfer")
			return
		}
		if job.UserID != "" && job.UserID != user.ID && user.Role != database.RoleAdmin {
			s.fail(w, fmt.Errorf("%w: download", database.ErrNotFound), "delete transfer")
			return
		}
		switch job.Status {
		case database.DownloadPending, database.DownloadRunning:
			writeError(w, http.StatusConflict, "该下载正在进行，请先取消再删除。")
			return
		}
		if err := s.drive.DeleteStaged(r.Context(), job); err != nil {
			s.fail(w, err, "delete transfer")
			return
		}
	default:
		writeError(w, http.StatusBadRequest, "kind must be upload or download")
		return
	}

	w.WriteHeader(http.StatusNoContent)
}
