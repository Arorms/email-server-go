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
	//   DELETE /api/messages/{id}            delete or move to trash
	//   PATCH /api/messages/{id}/trash       body {trashed: bool}; restore from trash
	//   PATCH /api/messages/{id}/archive     body {archived: bool}
	//   PATCH /api/messages/{id}/move        body {mailbox_type} to move between folders
	//   PATCH /api/messages/{id}/star        optional star state
	//   PATCH /api/messages/{id}/label       optional custom folder/label
	//   GET   /api/messages/unread-counts    unread count per mailbox for sidebar badges
	//   GET   /api/messages/search?q=...     search subject/from/body (P1)
	// Register literal paths such as /api/messages/search before /api/messages/{type}.
	r.Get("/api/messages/detail/{id}", h.Detail)
	r.Patch("/api/messages/mark-seen/{id}", h.MarkSeen)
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

// TODO(api): make read state two-way. Accept {seen: bool} (or add a mark-unread route) so the GUI
// can mark a message unread; the service/repository currently hard-code seen = true.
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

// TODO(api): return the created message (at minimum {"id": ...}) instead of an empty 200 so the
// client can select or patch the sent row without refetching the whole mailbox.
func (h *MessageHandler) Send(w http.ResponseWriter, r *http.Request) {
	var req service.MessageSendReq
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxHttpBodyBytes)).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
		return
	}

	err := h.svc.Send(r.Context(), req)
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
	w.WriteHeader(http.StatusOK)
}
