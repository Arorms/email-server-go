package model

import (
	"time"
	"uuid"
)

type User struct {
	UUID          uuid.UUID `json:"uuid"` // Subject of keycloak, the user uuid
	Username      string    `json:"username"`
	Name          string    `json:"name"`
	RegisterEmail string    `json:"register_email"` // RegisterEmail register email, not the email address of this system
	RegisteredAt  time.Time `json:"registered_at"`
	Email         string    `json:"email"` // Email username@arorms.cn
}
