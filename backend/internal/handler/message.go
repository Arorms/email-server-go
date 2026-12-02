package handler

import (
	"backend/internal/model"
	"backend/internal/service"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"gorm.io/gorm"
)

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

	err := h.svc.Send(r.Context(), req)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
}
