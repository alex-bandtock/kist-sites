data "google_sql_database_instance" "kist_pg" {
  project = var.project_id
  name    = var.cloudsql_instance_name
}

resource "google_service_account" "kist_sites_run" {
  project      = var.project_id
  account_id   = "${var.service_name}-sa"
  display_name = "Kist Sites Cloud Run (${var.service_name})"
}

resource "google_artifact_registry_repository" "kist_sites" {
  project       = var.project_id
  location      = var.region
  repository_id = var.service_name
  description   = "Kist Sites container images"
  format        = "DOCKER"

  cleanup_policies {
    id     = "keep-recent"
    action = "KEEP"
    most_recent_versions {
      keep_count = 5
    }
  }
}

# Dedicated logical database & least-privilege user on existing Kist CMS Cloud SQL instance (£0 extra DB cost)
resource "random_password" "db_password" {
  length  = 32
  special = false
}

resource "google_sql_database" "kist_sites" {
  project  = var.project_id
  name     = "kist_sites"
  instance = data.google_sql_database_instance.kist_pg.name
}

resource "google_sql_user" "kist_sites" {
  project  = var.project_id
  name     = "kist_sites"
  instance = data.google_sql_database_instance.kist_pg.name
  password = random_password.db_password.result
}

resource "google_project_iam_member" "cloudsql_client" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.kist_sites_run.email}"
}

# Secrets (user-managed UK GDPR replication strictly in europe-west2)
resource "random_id" "site_secrets_kek" {
  byte_length = 32
}

resource "random_id" "preview_signing_secret" {
  byte_length = 32
}

resource "random_id" "session_secret" {
  byte_length = 32
}

resource "random_id" "sso_secret" {
  byte_length = 32
}

resource "random_id" "provisioning_secret" {
  byte_length = 32
}

locals {
  database_url          = "postgresql://kist_sites:${random_password.db_password.result}@localhost/kist_sites?host=/cloudsql/${data.google_sql_database_instance.kist_pg.connection_name}"
  has_cloudflare_token  = nonsensitive(var.cloudflare_api_token != "")
  has_edge_proxy_secret = nonsensitive(var.edge_proxy_secret != "")

  managed_secret_keys = toset(concat(
    [
      "database-url",
      "site-secrets-kek",
      "preview-signing-secret",
      "session-secret",
      "sso-secret",
      "provisioning-secret",
    ],
    local.has_cloudflare_token ? ["cloudflare-token"] : [],
    local.has_edge_proxy_secret ? ["edge-proxy-secret"] : [],
  ))

  base_managed_secrets = {
    "database-url"           = local.database_url
    "site-secrets-kek"       = random_id.site_secrets_kek.hex
    "preview-signing-secret" = random_id.preview_signing_secret.hex
    "session-secret"         = random_id.session_secret.hex
    "sso-secret"             = var.kist_sites_sso_secret != "" ? var.kist_sites_sso_secret : random_id.sso_secret.hex
    "provisioning-secret"    = var.provisioning_api_secret != "" ? var.provisioning_api_secret : random_id.provisioning_secret.hex
  }

  optional_cloudflare_secrets = local.has_cloudflare_token ? {
    "cloudflare-token" = var.cloudflare_api_token
  } : {}

  optional_edge_proxy_secrets = local.has_edge_proxy_secret ? {
    "edge-proxy-secret" = var.edge_proxy_secret
  } : {}

  managed_secrets = merge(
    local.base_managed_secrets,
    local.optional_cloudflare_secrets,
    local.optional_edge_proxy_secrets,
  )
}

resource "google_secret_manager_secret" "secrets" {
  for_each  = local.managed_secret_keys
  project   = var.project_id
  secret_id = "${var.service_name}-${each.key}"

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }
}

resource "google_secret_manager_secret_version" "secrets" {
  for_each    = local.managed_secret_keys
  secret      = google_secret_manager_secret.secrets[each.key].id
  secret_data = local.managed_secrets[each.key]

  depends_on = [
    google_sql_database.kist_sites,
    google_sql_user.kist_sites,
  ]
}

resource "google_secret_manager_secret_iam_member" "secrets" {
  for_each  = local.managed_secret_keys
  project   = var.project_id
  secret_id = google_secret_manager_secret.secrets[each.key].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.kist_sites_run.email}"
}

resource "google_cloud_run_v2_service" "kist_sites" {
  project             = var.project_id
  name                = var.service_name
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = var.deletion_protection

  template {
    service_account                  = google_service_account.kist_sites_run.email
    max_instance_request_concurrency = 80
    timeout                          = "30s"

    scaling {
      min_instance_count = var.min_instances
      max_instance_count = var.max_instances
    }

    volumes {
      name = "cloudsql"
      cloud_sql_instance {
        instances = [data.google_sql_database_instance.kist_pg.connection_name]
      }
    }

    containers {
      image = var.image

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
        cpu_idle          = true
        startup_cpu_boost = true
      }

      volume_mounts {
        name       = "cloudsql"
        mount_path = "/cloudsql"
      }

      env {
        name  = "NODE_ENV"
        value = "production"
      }
      env {
        name  = "DB_POOL_MAX"
        value = "5"
      }
      env {
        name  = "AUTO_MIGRATE"
        value = "true"
      }
      env {
        name  = "CUSTOMISER_DIST_DIR"
        value = "/app/public"
      }
      env {
        name  = "PLATFORM_CONTROL_HOST"
        value = var.platform_control_host
      }
      env {
        name  = "PLATFORM_SUBDOMAIN_SUFFIX"
        value = var.platform_subdomain_suffix
      }
      env {
        name  = "DEFAULT_KIST_BASE_URL"
        value = var.default_kist_base_url
      }
      env {
        name  = "CLOUDFLARE_FALLBACK_ORIGIN"
        value = var.cloudflare_fallback_origin
      }

      dynamic "env" {
        for_each = var.cloudflare_zone_id != "" ? [var.cloudflare_zone_id] : []
        content {
          name  = "CLOUDFLARE_ZONE_ID"
          value = env.value
        }
      }

      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["database-url"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "SITE_SECRETS_KEK"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["site-secrets-kek"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "PREVIEW_SIGNING_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["preview-signing-secret"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "SESSION_SIGNING_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["session-secret"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "KIST_SITES_SSO_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["sso-secret"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "PROVISIONING_API_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.secrets["provisioning-secret"].secret_id
            version = "latest"
          }
        }
      }

      dynamic "env" {
        for_each = local.has_cloudflare_token ? [1] : []
        content {
          name = "CLOUDFLARE_API_TOKEN"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.secrets["cloudflare-token"].secret_id
              version = "latest"
            }
          }
        }
      }

      dynamic "env" {
        for_each = local.has_edge_proxy_secret ? [1] : []
        content {
          name = "EDGE_PROXY_SECRET"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.secrets["edge-proxy-secret"].secret_id
              version = "latest"
            }
          }
        }
      }

      liveness_probe {
        http_get {
          path = "/healthz"
        }
      }

      startup_probe {
        http_get {
          path = "/readyz"
        }
      }
    }
  }

  depends_on = [
    google_project_iam_member.cloudsql_client,
    google_secret_manager_secret_version.secrets,
    google_secret_manager_secret_iam_member.secrets,
  ]
}

resource "google_cloud_run_v2_service_iam_member" "public_invoker" {
  project  = var.project_id
  location = var.region
  name     = google_cloud_run_v2_service.kist_sites.name
  role     = "roles/run.invoker"
  member   = "allUsers"
}
