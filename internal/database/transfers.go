package database

import (
	"context"
	"sort"
	"strings"
)

// A transfer is an upload or a download. They live in separate tables because
// their state machines differ — an upload has a segment bitset, a download has
// a cache path — but the transfer panel shows one merged, filterable list, and
// that filtering has to happen in SQL rather than by fetching everything and
// sorting in the browser.

// TransferFilter narrows a query of transfer history. Zero values mean "no
// constraint", so the empty filter is the whole (limited) list.
type TransferFilter struct {
	// UserID scopes to one account. Server-initiated jobs have no user and are
	// visible to everyone, because they change the shared drive.
	UserID string
	// AllUsers lifts the scoping entirely, which is what an administrator
	// looking at the whole deployment wants.
	AllUsers bool
	// Statuses is an OR-set; empty means any status.
	Statuses []string
	// Sources is an OR-set over upload source and download mode.
	Sources []string
	// From and To bound created_at in Unix milliseconds. This is the date
	// filter the transfer page exposes.
	From, To int64
	// Query matches the transfer name.
	Query string
	Limit int
}

// TransferSummaryStats aggregates unfiltered transfer metrics for one user
// scope so summary badges and speed bars remain accurate regardless of active
// list filters.
type TransferSummaryStats struct {
	ActiveUploadIDs   []string
	ActiveDownloadIDs []string
	ActiveUploads     int
	ActiveDownloads   int
	CompletedToday    int
	BytesToday        int64
	TotalFinished     int
	Sources           []string
}

func (f TransferFilter) limit() int {
	if f.Limit <= 0 || f.Limit > 1000 {
		return 200
	}
	return f.Limit
}

// scope builds the ownership predicate shared by both tables.
func (f TransferFilter) scope() (string, []any) {
	if f.AllUsers {
		return "1 = 1", nil
	}
	return "(user_id = ? OR user_id IS NULL)", []any{f.UserID}
}

func inClause(column string, values []string) (string, []any) {
	if len(values) == 0 {
		return "", nil
	}
	placeholders := make([]string, len(values))
	args := make([]any, len(values))
	for i, v := range values {
		placeholders[i] = "?"
		args[i] = v
	}
	return column + " IN (" + strings.Join(placeholders, ", ") + ")", args
}

// expandStatuses maps UI-level status groups onto stored table values so
// querying "running" also matches queued ("pending") jobs, and querying
// "complete" on downloads also matches "ready" staged copies.
func expandStatuses(raw []string, isDownload bool) []string {
	if len(raw) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(raw)+2)
	add := func(s string) {
		if s == "" {
			return
		}
		seen[s] = struct{}{}
	}
	for _, s := range raw {
		switch s {
		case "running":
			add("pending")
			add("running")
		case "complete":
			add("complete")
			if isDownload {
				add("ready")
			}
		case "cancelled":
			add("cancelled")
			if isDownload {
				add("expired")
			}
		default:
			add(s)
		}
	}
	out := make([]string, 0, len(seen))
	for s := range seen {
		out = append(out, s)
	}
	sort.Strings(out)
	return out
}

func isDownloadOnlySource(s string) bool {
	return s == string(DownloadDirect) || s == string(DownloadStaged) || s == string(DownloadSegments)
}

func isDownloadMode(s string) bool {
	return isDownloadOnlySource(s) || s == string(DownloadWebDAV)
}

func (f TransferFilter) common(isDownload bool, sources []string) ([]string, []any) {
	scope, args := f.scope()
	where := []string{scope}

	if statuses := expandStatuses(f.Statuses, isDownload); len(statuses) > 0 {
		clause, extra := inClause("status", statuses)
		where = append(where, clause)
		args = append(args, extra...)
	}
	if len(sources) > 0 {
		col := "source"
		if isDownload {
			col = "mode"
		}
		clause, extra := inClause(col, sources)
		where = append(where, clause)
		args = append(args, extra...)
	}
	if f.From > 0 {
		where = append(where, "created_at >= ?")
		args = append(args, f.From)
	}
	if f.To > 0 {
		where = append(where, "created_at <= ?")
		args = append(args, f.To)
	}
	if q := strings.TrimSpace(f.Query); q != "" {
		where = append(where, "name LIKE ?")
		args = append(args, "%"+q+"%")
	}
	return where, args
}

// FilterUploads returns matching upload jobs, newest first.
func (d *DB) FilterUploads(ctx context.Context, f TransferFilter) ([]UploadJob, error) {
	var uploadSources []string
	if len(f.Sources) > 0 {
		for _, s := range f.Sources {
			if !isDownloadOnlySource(s) {
				uploadSources = append(uploadSources, s)
			}
		}
		// Every requested source was download-only (e.g. staged / direct / segments).
		if len(uploadSources) == 0 {
			return nil, nil
		}
	}

	where, args := f.common(false, uploadSources)
	args = append(args, f.limit())

	rows, err := d.read.QueryContext(ctx,
		`SELECT `+jobCols+` FROM upload_jobs WHERE `+strings.Join(where, " AND ")+
			` ORDER BY CASE WHEN status IN ('pending', 'running') THEN 0 ELSE 1 END, created_at DESC LIMIT ?`, args...)
	if err != nil {
		return nil, Translate(err)
	}
	defer rows.Close()

	var out []UploadJob
	for rows.Next() {
		j, err := scanJob(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, j)
	}
	return out, Translate(rows.Err())
}

// FilterDownloads returns matching download jobs, newest first.
func (d *DB) FilterDownloads(ctx context.Context, f TransferFilter) ([]DownloadJob, error) {
	var downloadModes []string
	if len(f.Sources) > 0 {
		for _, s := range f.Sources {
			if isDownloadMode(s) {
				downloadModes = append(downloadModes, s)
			}
		}
		// Every requested source was upload-only (e.g. webui / local / remote / plugin).
		if len(downloadModes) == 0 {
			return nil, nil
		}
	}

	where, args := f.common(true, downloadModes)
	args = append(args, f.limit())

	rows, err := d.read.QueryContext(ctx,
		`SELECT `+downloadCols+` FROM download_jobs WHERE `+strings.Join(where, " AND ")+
			` ORDER BY CASE WHEN status IN ('pending', 'running') THEN 0 ELSE 1 END, created_at DESC LIMIT ?`, args...)
	if err != nil {
		return nil, Translate(err)
	}
	defer rows.Close()

	var out []DownloadJob
	for rows.Next() {
		j, err := scanDownload(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, j)
	}
	return out, Translate(rows.Err())
}

// SegmentCountsForFiles returns segment_count keyed by file_id so download
// transfer rows can display accurate multi-segment badges in one batch query.
func (d *DB) SegmentCountsForFiles(ctx context.Context, fileIDs []string) (map[string]int, error) {
	if len(fileIDs) == 0 {
		return nil, nil
	}
	seen := make(map[string]struct{}, len(fileIDs))
	unique := make([]string, 0, len(fileIDs))
	for _, id := range fileIDs {
		if id == "" {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		unique = append(unique, id)
	}
	if len(unique) == 0 {
		return nil, nil
	}

	clause, args := inClause("id", unique)
	rows, err := d.read.QueryContext(ctx, `SELECT id, segment_count FROM files WHERE `+clause, args...)
	if err != nil {
		return nil, Translate(err)
	}
	defer rows.Close()

	out := make(map[string]int, len(unique))
	for rows.Next() {
		var id string
		var count int
		if err := rows.Scan(&id, &count); err != nil {
			return nil, Translate(err)
		}
		out[id] = count
	}
	return out, Translate(rows.Err())
}

// TransferSummary computes unfiltered summary counts, today's completed volume,
// active job IDs and available source facets for the caller's scope.
func (d *DB) TransferSummary(ctx context.Context, userID string, allUsers bool, todayStartMS int64) (TransferSummaryStats, error) {
	f := TransferFilter{UserID: userID, AllUsers: allUsers}
	scope, scopeArgs := f.scope()

	var stats TransferSummaryStats
	sourceSet := make(map[string]struct{})

	// Active uploads
	upActiveRows, err := d.read.QueryContext(ctx,
		`SELECT id FROM upload_jobs WHERE `+scope+` AND status IN ('pending', 'running')`, scopeArgs...)
	if err != nil {
		return stats, Translate(err)
	}
	for upActiveRows.Next() {
		var id string
		if err := upActiveRows.Scan(&id); err != nil {
			upActiveRows.Close()
			return stats, Translate(err)
		}
		stats.ActiveUploadIDs = append(stats.ActiveUploadIDs, id)
	}
	if err := upActiveRows.Err(); err != nil {
		upActiveRows.Close()
		return stats, Translate(err)
	}
	upActiveRows.Close()
	stats.ActiveUploads = len(stats.ActiveUploadIDs)

	// Active downloads
	dlActiveRows, err := d.read.QueryContext(ctx,
		`SELECT id FROM download_jobs WHERE `+scope+` AND status IN ('pending', 'running')`, scopeArgs...)
	if err != nil {
		return stats, Translate(err)
	}
	for dlActiveRows.Next() {
		var id string
		if err := dlActiveRows.Scan(&id); err != nil {
			dlActiveRows.Close()
			return stats, Translate(err)
		}
		stats.ActiveDownloadIDs = append(stats.ActiveDownloadIDs, id)
	}
	if err := dlActiveRows.Err(); err != nil {
		dlActiveRows.Close()
		return stats, Translate(err)
	}
	dlActiveRows.Close()
	stats.ActiveDownloads = len(stats.ActiveDownloadIDs)

	// Finished totals & today's completed stats (uploads)
	var upFinished, upTodayCount int
	var upTodayBytes int64
	upArgs := append([]any{todayStartMS, todayStartMS}, scopeArgs...)
	if err := d.read.QueryRowContext(ctx,
		`SELECT
			COALESCE(SUM(CASE WHEN status IN ('complete', 'failed', 'cancelled') THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN status = 'complete' AND (CASE WHEN finished_at > 0 THEN finished_at ELSE created_at END) >= ? THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN status = 'complete' AND (CASE WHEN finished_at > 0 THEN finished_at ELSE created_at END) >= ? THEN total_size ELSE 0 END), 0)
		 FROM upload_jobs WHERE `+scope, upArgs...).Scan(&upFinished, &upTodayCount, &upTodayBytes); err != nil {
		return stats, Translate(err)
	}

	// Finished totals & today's completed stats (downloads)
	var dlFinished, dlTodayCount int
	var dlTodayBytes int64
	dlArgs := append([]any{todayStartMS, todayStartMS}, scopeArgs...)
	if err := d.read.QueryRowContext(ctx,
		`SELECT
			COALESCE(SUM(CASE WHEN status IN ('complete', 'ready', 'failed', 'cancelled', 'expired') THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN status IN ('complete', 'ready') AND (CASE WHEN finished_at > 0 THEN finished_at ELSE created_at END) >= ? THEN 1 ELSE 0 END), 0),
			COALESCE(SUM(CASE WHEN status IN ('complete', 'ready') AND (CASE WHEN finished_at > 0 THEN finished_at ELSE created_at END) >= ? THEN total_size ELSE 0 END), 0)
		 FROM download_jobs WHERE `+scope, dlArgs...).Scan(&dlFinished, &dlTodayCount, &dlTodayBytes); err != nil {
		return stats, Translate(err)
	}

	stats.TotalFinished = upFinished + dlFinished
	stats.CompletedToday = upTodayCount + dlTodayCount
	stats.BytesToday = upTodayBytes + dlTodayBytes

	// Distinct sources across upload_jobs and download_jobs
	srcRows, err := d.read.QueryContext(ctx,
		`SELECT DISTINCT source FROM upload_jobs WHERE `+scope+` AND source <> ''`, scopeArgs...)
	if err != nil {
		return stats, Translate(err)
	}
	for srcRows.Next() {
		var s string
		if err := srcRows.Scan(&s); err == nil && s != "" {
			sourceSet[s] = struct{}{}
		}
	}
	srcRows.Close()

	modeRows, err := d.read.QueryContext(ctx,
		`SELECT DISTINCT mode FROM download_jobs WHERE `+scope+` AND mode <> ''`, scopeArgs...)
	if err != nil {
		return stats, Translate(err)
	}
	for modeRows.Next() {
		var m string
		if err := modeRows.Scan(&m); err == nil && m != "" {
			sourceSet[m] = struct{}{}
		}
	}
	modeRows.Close()

	for s := range sourceSet {
		stats.Sources = append(stats.Sources, s)
	}
	sort.Strings(stats.Sources)
	return stats, nil
}

// terminalStatuses are the only ones history deletion will touch. Deleting a
// running job's row would orphan the transfer that is still writing to it.
var terminalStatuses = []string{"complete", "failed", "cancelled", "expired", "ready"}

// DeleteFinishedUploads removes history rows. ids narrows to specific jobs;
// with no ids every finished row matching the filter goes.
func (d *DB) DeleteFinishedUploads(ctx context.Context, f TransferFilter, ids []string) (int64, error) {
	where, args := f.common(false, nil)

	clause, extra := inClause("status", terminalStatuses)
	where = append(where, clause)
	args = append(args, extra...)

	if len(ids) > 0 {
		idClause, idArgs := inClause("id", ids)
		where = append(where, idClause)
		args = append(args, idArgs...)
	}

	res, err := d.write.ExecContext(ctx,
		`DELETE FROM upload_jobs WHERE `+strings.Join(where, " AND "), args...)
	if err != nil {
		return 0, Translate(err)
	}
	n, _ := res.RowsAffected()
	return n, nil
}

// FinishedDownloadsToDelete resolves which download rows a deletion would
// remove, so the caller can unlink their cached files before the rows that
// point at them are gone.
func (d *DB) FinishedDownloadsToDelete(ctx context.Context, f TransferFilter, ids []string) ([]DownloadJob, error) {
	where, args := f.common(true, nil)

	clause, extra := inClause("status", terminalStatuses)
	where = append(where, clause)
	args = append(args, extra...)

	if len(ids) > 0 {
		idClause, idArgs := inClause("id", ids)
		where = append(where, idClause)
		args = append(args, idArgs...)
	}

	rows, err := d.read.QueryContext(ctx,
		`SELECT `+downloadCols+` FROM download_jobs WHERE `+strings.Join(where, " AND "), args...)
	if err != nil {
		return nil, Translate(err)
	}
	defer rows.Close()

	var out []DownloadJob
	for rows.Next() {
		j, err := scanDownload(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, j)
	}
	return out, Translate(rows.Err())
}

// DeleteDownloads removes the named download rows.
func (d *DB) DeleteDownloads(ctx context.Context, ids []string) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	clause, args := inClause("id", ids)
	res, err := d.write.ExecContext(ctx, `DELETE FROM download_jobs WHERE `+clause, args...)
	if err != nil {
		return 0, Translate(err)
	}
	n, _ := res.RowsAffected()
	return n, nil
}
