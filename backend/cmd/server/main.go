package main

import (
	"backend/internal/auth"
	"backend/internal/config"
	"backend/internal/handler"
	"backend/internal/repository"
	"backend/internal/service"
	"backend/internal/storage"
	"context"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/resend/resend-go/v4"
)

func main() {
	log.SetOutput(os.Stdout)

	configPath := flag.String("c", "config.yml", "path to config file")
	flag.Parse()

	cfg, err := config.Load(*configPath)
	if err != nil {
		log.Fatalf("failed to load config: %v", err)
	}

	db, err := repository.Connect(cfg.DB)
	if err != nil {
		log.Fatalf("failed to connect to database: %v", err)
	}

	client := resend.NewClient(cfg.Resend.APIKey)
	verifier, err := auth.NewVerifier(context.Background(), cfg.OIDC.Issuer, cfg.OIDC.Audience)
	if err != nil {
		log.Fatalf("failed to create verifier: %v", err)
	}

	userRepo := repository.NewUserRepository(db)
	messageRepo := repository.NewMessageRepository(db)
	attachmentRepo := repository.NewAttachmentRepository(db)

	store, err := storage.NewMinIOStore(cfg.MinIO)
	if err != nil {
		log.Fatalf("failed to create minio client: %v", err)
	}

	userSvc := service.NewUserService(userRepo)
	attachmentSvc := service.NewAttachmentService(attachmentRepo, store, int64(cfg.Email.MaxFileSize))
	messageSvc := service.NewMessageService(messageRepo, userRepo, client, attachmentSvc, cfg.Email)

	messageHandler := handler.NewMessageHandler(messageSvc)
	resendHandler := handler.NewResendHandler(messageSvc, client, cfg.Resend.WebhookSecret)
	userHandler := handler.NewUserHandler(userSvc)
	healthHandler := handler.NewHealthHandler()
	attachmentHandler := handler.NewAttachmentHandler(attachmentSvc, int64(cfg.Email.MaxFileSize))

	router := chi.NewRouter()
	router.Use(middleware.RequestID)
	router.Use(middleware.Logger)
	router.Use(middleware.Recoverer)
	router.Use(cors.Handler(cors.Options{
		AllowedOrigins: cfg.CORS.AllowedOrigins,
		AllowedMethods: []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders: []string{"Accept", "Authorization", "Content-Type"},
		MaxAge:         300,
	}))

	// Public API
	healthHandler.RegisterRoutes(router)
	resendHandler.RegisterRoutes(router)

	// Authorized API
	router.Group(func(r chi.Router) {
		r.Use(auth.Middleware(verifier))
		messageHandler.RegisterRoutes(r)
		userHandler.RegisterRoutes(r)
		attachmentHandler.RegisterRoutes(r)
	})

	log.Printf("Server started on port: %d", cfg.Server.Port)
	if err := http.ListenAndServe(fmt.Sprintf(":%d", cfg.Server.Port), router); err != nil {
		log.Fatalf("failed to start server: %v", err)
	}
}
