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

locals {
  database_url = "postgresql://kist_sites:${random_password.db_password.result}@localhost/kist_sites?host=/cloudsql/${data.google_sql_database_instance.kist_pg.connection_name}"

  managed_secrets = {
    "database-url"           = local.database_url
    "site-secrets-kek"       = random_id.site_secrets_kek.hex
    "preview-signing-secret" = random_id.preview_signing_secret.hex
  }
}

resource "google_secret_manager_secret" "secrets" {
  for_each  = local.managed_secrets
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
  for_each    = local.managed_secrets
  secret      = google_secret_manager_secret.secrets[each.key].id
  secret_data = each.value

  depends_on = [
    google_sql_database.kist_sites,
    google_sql_user.kist_sites,
  ]
}

resource "google_secret_manager_secret_iam_member" "secrets" {
  for_each  = local.managed_secrets
  project   = var.project_id
  secret_id = google_secret_manager_secret.secrets[each.key].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.kist_sites_run.email}"
}

resource "google_cloud_run_v2_service" "kist_sites" {
  project  = var.project_id
  name     = var.service_name
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"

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
        cpu_idle = true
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

output "service_url" {
  value = google_cloud_run_v2_service.kist_sites.uri
}
