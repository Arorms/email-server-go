package handler

import (
	"backend/internal/service"
	"net/http"

	"github.com/go-chi/chi/v5"
)

type UserHandler struct {
	svc *service.UserService
}

func NewUserHandler(svc *service.UserService) *UserHandler {
	return &UserHandler{
		svc: svc,
	}
}

func (h *UserHandler) RegisterRoutes(r chi.Router) {
	r.Post("/api/register", h.Register)
}

func (h *UserHandler) Register(w http.ResponseWriter, r *http.Request) {
	h.svc.Register(r.Context())
	w.WriteHeader(http.StatusOK)
}
