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

type MeInfo struct {
	auth.Principal
	IsRegistered bool `json:"is_registered"`
}

func (s *UserService) Register(ctx context.Context) error {
	principal, _ := auth.PrincipalFromContext(ctx)

	return s.repo.Register(ctx, model.User{
		UUID:          principal.Subject,
		Username:      principal.Username,
		Name:          principal.Name,
		Email:         principal.Username + "@arorms.cn",
		RegisterEmail: principal.Email,
		RegisteredAt:  time.Now(),
	})
}

func (s *UserService) Me(ctx context.Context) (MeInfo, error) {
	principal, _ := auth.PrincipalFromContext(ctx)
	isRegistered, err := s.repo.ExistsByUUID(ctx, principal.Subject)
	if err != nil {
		return MeInfo{}, err
	}
	return MeInfo{
		principal,
		isRegistered,
	}, nil
}
