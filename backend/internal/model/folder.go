package model

import "uuid"

type Folder struct {
	ID     int64
	UserID uuid.UUID
	Label  string
}
