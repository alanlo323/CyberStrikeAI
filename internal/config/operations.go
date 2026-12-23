package config

// OperationsConfig controls shared research, observability and execution services.
// Secrets and storage roots are deliberately not configurable by tool arguments.
type OperationsConfig struct {
	FetchEnabled     bool          `yaml:"fetch_enabled" json:"fetch_enabled"`
	HTTPEnabled      bool          `yaml:"http_enabled" json:"http_enabled"`
	RecordHTTP       bool          `yaml:"record_http" json:"record_http"`
	RecordLLM        bool          `yaml:"record_llm" json:"record_llm"`
	RetentionDays    int           `yaml:"retention_days" json:"retention_days"`
	MaxBodyBytes     int           `yaml:"max_body_bytes" json:"max_body_bytes"`
	AllowPrivateHTTP bool          `yaml:"allow_private_http" json:"allow_private_http"`
	ScriptReview     bool          `yaml:"script_review" json:"script_review"`
	Sandbox          SandboxConfig `yaml:"sandbox" json:"sandbox"`
}
type SandboxConfig struct {
	Enabled   bool    `yaml:"enabled" json:"enabled"`
	Image     string  `yaml:"image" json:"image"`
	Network   string  `yaml:"network" json:"network"` // none | bridge | explicitly provisioned network
	MemoryMiB int     `yaml:"memory_mib" json:"memory_mib"`
	CPUs      float64 `yaml:"cpus" json:"cpus"`
	PIDs      int     `yaml:"pids" json:"pids"`
	// HostWorkspaceRoot maps this process's workspace root to the path the
	// Docker daemon can bind. Required when the app runs inside a container and
	// the daemon is outside it: the container's own path does not exist on the
	// daemon host, so a bind mount would silently create an empty directory.
	// Example for Docker Desktop on Windows:
	//   host_workspace_root: /run/desktop/mnt/host/d/csai-data/workspace
	HostWorkspaceRoot string `yaml:"host_workspace_root,omitempty" json:"host_workspace_root,omitempty"`
}
