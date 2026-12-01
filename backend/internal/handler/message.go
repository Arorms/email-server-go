package handler

import (
	"backend/internal/service"
	"encoding/json"
	"io"
	"log"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/resend/resend-go/v4"
)

const maxHttpBodyBytes = 5 << 20 // 5 MiB

type MessageHandler struct {
	svc           *service.MessageService
	client        *resend.Client
	webhookSecret string
}

func NewMessageHandler(svc *service.MessageService, client *resend.Client, webhookSecret string) *MessageHandler {
	return &MessageHandler{
		svc:           svc,
		client:        client,
		webhookSecret: webhookSecret,
	}
}

func (h *MessageHandler) RegisterRoutes(r chi.Router) {
	r.Post("/api", h.Send)
	r.Post("/webhooks/resend", h.ReceiveWebhook)
}

func (h *MessageHandler) List(w http.ResponseWriter, r *http.Request) {

}

func (h *MessageHandler) Send(w http.ResponseWriter, r *http.Request) {
	var req service.MessageSendReq
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxHttpBodyBytes)).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
		return
	}

	err := h.svc.Send(r.Context(), req)
	if err != nil {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusOK)
}

type webhookEvent struct {
	Type string `json:"type"`
	Data struct {
		EmailID string `json:"email_id"`
	} `json:"data"`
}

func (h *MessageHandler) ReceiveWebhook(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxHttpBodyBytes))
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if err := h.client.Webhooks.Verify(&resend.VerifyWebhookOptions{
		Payload: string(body),
		Headers: resend.WebhookHeaders{
			Id:        r.Header.Get("svix-id"),
			Timestamp: r.Header.Get("svix-timestamp"),
			Signature: r.Header.Get("svix-signature"),
		},
		WebhookSecret: h.webhookSecret,
	}); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	var e webhookEvent
	if err := json.Unmarshal(body, &e); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	if e.Type != resend.EventEmailReceived {
		w.WriteHeader(http.StatusOK)
		return
	}

	if err := h.svc.HandleReceived(r.Context(), e.Data.EmailID); err != nil {
		log.Println("handle received %s: %v", e.Data.EmailID, err)
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusOK)
}
