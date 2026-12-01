package service

import (
	"backend/internal/auth"
	"backend/internal/model"
	"backend/internal/repository"
	"context"
	"time"
)

type UserService struct {
	repo *repository.UserRepository
}

func NewUserService(repo *repository.UserRepository) *UserService {
	return &UserService{
		repo: repo,
	}
}

func (s *UserService) Register(ctx context.Context) error {
	principal, _ := auth.UserFromContext(ctx)

	return s.repo.Register(ctx, model.User{
		UUID:          principal.Subject,
		Username:      principal.Username,
		Name:          principal.Name,
		Email:         principal.Username + "@arorms.cn",
		RegisterEmail: principal.Email,
		RegisteredAt:  time.Now(),
	})
}
