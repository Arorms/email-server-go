package handler

import (
	"backend/internal/model"
	"backend/internal/service"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"os"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/minio/minio-go/v7"
	"gorm.io/gorm"
)

type AttachmentHandler struct {
	svc         *service.AttachmentService
	maxFileSize int64
}

func NewAttachmentHandler(svc *service.AttachmentService, maxFileSize int64) *AttachmentHandler {
	return &AttachmentHandler{
		svc:         svc,
		maxFileSize: maxFileSize,
	}
}

func (h *AttachmentHandler) RegisterRoutes(r chi.Router) {
	r.Get("/api/attachments", h.List)
	r.Post("/api/attachments", h.Upload)
	r.Get("/api/attachments/download/{id}", h.Download)
	r.Delete("/api/attachments/{id}", h.Delete)
}

func (h *AttachmentHandler) List(w http.ResponseWriter, r *http.Request) {
	page, _ := strconv.Atoi(r.URL.Query().Get("page"))
	size, _ := strconv.Atoi(r.URL.Query().Get("size"))

	resp, err := h.svc.List(r.Context(), page, size)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(resp)
}

func (h *AttachmentHandler) Upload(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, h.maxFileSize+1<<20)

	mr, err := r.MultipartReader()
	if err != nil {
		http.Error(w, "multipart/form-data is required", http.StatusBadRequest)
		return
	}

	var (
		tmp       *os.File
		filename  string
		mediaType string
		size      int64
	)

	var attachment *model.Attachment
	for {
		part, err := mr.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		if part.FormName() != "file" {
			_ = part.Close()
			continue
		}

		filename = part.FileName()
		mediaType = part.Header.Get("Content-Type")
		tmp, err = os.CreateTemp("", "mail-attachment-*")
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		defer func() {
			name := tmp.Name()
			_ = tmp.Close()
			_ = os.Remove(name)
		}()

		size, err = io.Copy(tmp, io.LimitReader(part, h.maxFileSize+1))
		_ = part.Close()
		if err != nil {
			// The realistic failure here is the MaxBytesReader limit tripping mid-stream.
			http.Error(w, "file too large", http.StatusRequestEntityTooLarge)
			return
		}

		if size > h.maxFileSize {
			http.Error(w, "file too large", http.StatusRequestEntityTooLarge)
			return
		}

		if _, err := tmp.Seek(0, io.SeekStart); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		attachment, err = h.svc.Upload(r.Context(), filename, mediaType, size, tmp)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		break
	}

	if attachment == nil {
		http.Error(w, "file is required", http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(attachment)
}

func (h *AttachmentHandler) Download(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		http.Error(w, "Invalid attachment id", http.StatusBadRequest)
		return
	}

	attachment, body, size, err := h.svc.Download(r.Context(), id)
	if err != nil {
		var minioErr minio.ErrorResponse
		if errors.Is(err, gorm.ErrRecordNotFound) ||
			(errors.As(err, &minioErr) && minioErr.Code == "NoSuchKey") {
			http.Error(w, "Attachment not found", http.StatusNotFound)
			return
		}
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer body.Close()

	w.Header().Set("Content-Type", attachment.ContentType)
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": attachment.Filename}))
	w.Header().Set("Content-Length", strconv.FormatInt(size, 10))
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, body)
}

func (h *AttachmentHandler) Delete(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		http.Error(w, "Invalid attachment id", http.StatusBadRequest)
		return
	}

	if err := h.svc.Delete(r.Context(), id); err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			http.Error(w, "Attachment not found", http.StatusNotFound)
			return
		}
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}
