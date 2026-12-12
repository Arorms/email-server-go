package handler

import (
	"backend/internal/model"
	"backend/internal/service"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"gorm.io/gorm"
)

// TODO(api): return a consistent JSON error envelope from every handler instead of http.Error
// plain text. The GUI client must distinguish validation (400), not-found (404), conflict (409)
// and server (500) failures; only Send currently returns JSON.
const maxHttpBodyBytes = 5 << 20 // 5 MiB

type MessageHandler struct {
	svc *service.MessageService
}

func NewMessageHandler(svc *service.MessageService) *MessageHandler {
	return &MessageHandler{
		svc: svc,
	}
}

func (h *MessageHandler) RegisterRoutes(r chi.Router) {
	// TODO(api): add the mailbox operations the GUI client depends on. Scope every new route by
	// auth.PrincipalFromContext, like the existing ones:
	//   POST  /api/messages/draft            create a draft
	//   PUT   /api/messages/draft/{id}       update a draft (Send only writes SENT today)
	//   PATCH /api/messages/{id}/seen        body {seen: bool}; current route can only mark read
	//   PATCH /api/messages/{id}/star        optional star state
	//   PATCH /api/messages/{id}/label       optional custom folder/label
	//   GET   /api/messages/unread-counts    unread count per mailbox for sidebar badges
	//   GET   /api/messages/search?q=...     search subject/from/body (P1)
	// Register literal paths such as /api/messages/mailbox before /api/messages/{type}.
	r.Get("/api/messages/detail/{id}", h.Detail)
	r.Patch("/api/messages/mark-seen/{id}", h.MarkSeen)
	r.Patch("/api/messages/mailbox", h.Move)
	r.Post("/api/messages/delete", h.Delete)
	r.Get("/api/messages/{type}", h.List)
	r.Post("/api/messages", h.Send)
}

var mailboxTypes = map[string]model.MailboxType{
	"inbox":   model.MailboxTypeInbox,
	"draft":   model.MailboxTypeDraft,
	"sent":    model.MailboxTypeSent,
	"trash":   model.MailboxTypeTrash,
	"archive": model.MailboxTypeArchive,
}

func (h *MessageHandler) List(w http.ResponseWriter, r *http.Request) {
	mailboxType, ok := mailboxTypes[chi.URLParam(r, "type")]
	if !ok {
		http.Error(w, "Invalid mailbox type", http.StatusBadRequest)
		return
	}

	page, _ := strconv.Atoi(r.URL.Query().Get("page"))
	size, _ := strconv.Atoi(r.URL.Query().Get("size"))

	resp, err := h.svc.List(r.Context(), page, size, mailboxType)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(resp)
}

func (h *MessageHandler) Detail(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		http.Error(w, "Invalid message id", http.StatusBadRequest)
		return
	}

	message, err := h.svc.GetByID(r.Context(), id)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			http.Error(w, "Message not found", http.StatusNotFound)
			return
		}
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(message)
}

func (h *MessageHandler) MarkSeen(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		http.Error(w, "Invalid message id", http.StatusBadRequest)
		return
	}
	if err := h.svc.MarkSeen(r.Context(), id); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *MessageHandler) Send(w http.ResponseWriter, r *http.Request) {
	var req service.MessageSendReq
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxHttpBodyBytes)).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
		return
	}

	sent, err := h.svc.Send(r.Context(), req)
	if err != nil {
		switch {
		case errors.Is(err, gorm.ErrRecordNotFound):
			http.Error(w, "Attachment not found", http.StatusNotFound)
		case errors.Is(err, service.ErrTooManyAttachments), errors.Is(err, service.ErrAttachmentsTooLarge):
			http.Error(w, err.Error(), http.StatusBadRequest)
		default:
			log.Println("send:", err)
			http.Error(w, "send failed", http.StatusInternalServerError)
		}
		return
	}

	w.Header().Set("Content-Type", "application/json")
	if sent == nil {
		// Delivered, but the SENT row could not be persisted: the client has no
		// row to select or patch and falls back to refetching the mailbox.
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(struct{}{})
		return
	}
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(sent)
}

// maxIDBatchSize caps how many messages one batch request may carry.
const maxIDBatchSize = 1000

// Move handles PATCH /api/messages/mailbox: {ids, mailbox_type}. One uniform
// column update — the delete→trash / archive / restore intent mapping happens
// on the client. Returns the number of rows actually moved.
func (h *MessageHandler) Move(w http.ResponseWriter, r *http.Request) {
	var req struct {
		IDs         []int64 `json:"ids"`
		MailboxType string  `json:"mailbox_type"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxHttpBodyBytes)).Decode(&req); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if len(req.IDs) == 0 {
		http.Error(w, "ids must not be empty", http.StatusBadRequest)
		return
	}
	if len(req.IDs) > maxIDBatchSize {
		http.Error(w, "too many ids", http.StatusBadRequest)
		return
	}
	mailboxType, ok := mailboxTypes[req.MailboxType]
	if !ok {
		http.Error(w, "Invalid mailbox type", http.StatusBadRequest)
		return
	}

	moved, err := h.svc.Move(r.Context(), req.IDs, mailboxType)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]int64{"moved": moved})
}

// Delete handles POST /api/messages/delete: {ids}. Permanent delete — only rows
// currently in TRASH match; ids elsewhere are left untouched. The count lets the
// client reconcile its selection against what actually went away.
func (h *MessageHandler) Delete(w http.ResponseWriter, r *http.Request) {
	var req struct {
		IDs []int64 `json:"ids"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxHttpBodyBytes)).Decode(&req); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if len(req.IDs) == 0 {
		http.Error(w, "ids must not be empty", http.StatusBadRequest)
		return
	}
	if len(req.IDs) > maxIDBatchSize {
		http.Error(w, "too many ids", http.StatusBadRequest)
		return
	}

	deleted, err := h.svc.DeleteFromTrash(r.Context(), req.IDs)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]int64{"deleted": deleted})
}
