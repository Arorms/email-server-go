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

type ResendHandler struct {
	svc           *service.MessageService
	client        *resend.Client
	webhookSecret string
}

func NewResendHandler(svc *service.MessageService, client *resend.Client, webhookSecret string) *ResendHandler {
	return &ResendHandler{
		svc:           svc,
		client:        client,
		webhookSecret: webhookSecret,
	}
}

func (h *ResendHandler) RegisterRoutes(r chi.Router) {
	r.Post("/webhooks/resend", h.ReceiveWebhook)
}

type webhookEvent struct {
	Type string `json:"type"`
	Data struct {
		EmailID string `json:"email_id"`
	} `json:"data"`
}

func (h *ResendHandler) ReceiveWebhook(w http.ResponseWriter, r *http.Request) {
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

	// TODO(api): handle delivery lifecycle events (delivered, bounced, complained, ...) instead of
	// acknowledging and dropping them; the GUI may want a failed-delivery state on sent mail.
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
