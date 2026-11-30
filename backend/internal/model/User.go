package model

import "uuid"

// User principal payload from keycloak
type User struct {
	Subject  uuid.UUID `json:"subject"` // Subject of keycloak, the user uuid
	Username string    `json:"username"`
	Email    string    `json:"email"` // Email register email, not the email address of this system
}
