package config

import (
	"fmt"

	"github.com/jinzhu/configor"
)

// TODO(config): add a mail domain setting (e.g. Server.MailDomain) instead of hard-coding
// "@arorms.cn" in the message service.
type Configs struct {
	Server ServerConfig   `yaml:"server"`
	DB     DatabaseConfig `yaml:"database"`
	CORS   CORSConfig     `yaml:"cors"`
	Resend ResendConfig   `yaml:"resend"`
	OIDC   OIDCConfig     `yaml:"oidc"`
}

type ServerConfig struct {
	Port int `yaml:"port" default:"8080"`
	// Timezone is the zone dates are displayed in, e.g. Asia/Shanghai. Empty
	// means UTC, so the host's clock never shifts what a reader sees.
	Timezone string `yaml:"timezone" default:"Asia/Shanghai"`
}

type DatabaseConfig struct {
	Host     string `yaml:"host" default:"localhost"`
	Port     int    `yaml:"port" default:"5432"`
	Username string `yaml:"username"`
	Password string `yaml:"password"`
	Name     string `yaml:"name"`
}

type CORSConfig struct {
	AllowedOrigins []string `yaml:"allowed_origins"`
}

type ResendConfig struct {
	APIKey        string `yaml:"api_key" default:""`
	WebhookSecret string `yaml:"webhook_secret" default:""`
}

type OIDCConfig struct {
	Issuer   string `yaml:"issuer" default:"https://auth.arorms.cn/realms/arorms"`
	Audience string `yaml:"audience" default:"email-backend-go"`
}

func Load(path string) (Configs, error) {
	var cfg Configs
	if err := configor.Load(&cfg, path); err != nil {
		return Configs{}, fmt.Errorf("load config %s: %w", path, err)
	}
	return cfg, nil
}
