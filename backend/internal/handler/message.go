package handler

import (
	"backend/internal/service"
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"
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
	r.Post("/api/message", h.Send)
}

func (h *MessageHandler) List(w http.ResponseWriter, r *http.Request) {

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
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
}
