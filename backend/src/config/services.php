<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'fcm' => [
        // Firebase project id (from google-services.json → project_info.project_id).
        'project_id' => env('FCM_PROJECT_ID', 'fcatory23-apk'),
        // Raw JSON or base64(JSON) for the Firebase Admin SDK service-account key.
        'service_account_json' => env('FCM_SERVICE_ACCOUNT_JSON'),
        // Optional absolute path to the service-account JSON file (preferred in k8s mounts).
        'service_account_path' => env('FCM_SERVICE_ACCOUNT_PATH'),
        // Deprecated: legacy HTTP API server key (Cloud Messaging API Legacy). Prefer HTTP v1.
        'server_key' => env('FCM_SERVER_KEY'),
        'legacy_send_endpoint' => env('FCM_LEGACY_SEND_ENDPOINT', 'https://fcm.googleapis.com/fcm/send'),
    ],

    'google_calendar' => [
        'client_id' => env('GOOGLE_CALENDAR_CLIENT_ID'),
        'client_secret' => env('GOOGLE_CALENDAR_CLIENT_SECRET'),
        'redirect_uri' => env(
            'GOOGLE_CALENDAR_REDIRECT_URI',
            rtrim((string) env('APP_URL', 'http://localhost'), '/') . '/api/v1/calendar/integration/callback',
        ),
        // Calendar meetings only — Gmail/CRM mailbox uses google_mail scopes via Email Accounts.
        'scopes' => array_values(array_filter(array_map('trim', explode(',', (string) env(
            'GOOGLE_CALENDAR_SCOPES',
            'openid,email,profile,https://www.googleapis.com/auth/calendar.events',
        ))))),
    ],

    // Email Accounts OAuth may reuse Google client credentials, but always uses
    // its own callback so Gmail and Calendar consent flows remain isolated.
    'google_mail' => [
        'client_id' => env('GOOGLE_MAIL_CLIENT_ID', env('GOOGLE_CALENDAR_CLIENT_ID')),
        'client_secret' => env('GOOGLE_MAIL_CLIENT_SECRET', env('GOOGLE_CALENDAR_CLIENT_SECRET')),
        'redirect_uri' => env(
            'GOOGLE_MAIL_REDIRECT_URI',
            rtrim((string) env('APP_URL', 'http://localhost'), '/') . '/api/v1/email-accounts/oauth/google/callback',
        ),
        'scopes' => array_values(array_filter(array_map('trim', explode(',', (string) env(
            'GOOGLE_MAIL_SCOPES',
            'openid,email,profile,https://www.googleapis.com/auth/gmail.send,https://www.googleapis.com/auth/gmail.modify',
        ))))),
    ],

    'microsoft_mail' => [
        'client_id' => env('MICROSOFT_MAIL_CLIENT_ID'),
        'client_secret' => env('MICROSOFT_MAIL_CLIENT_SECRET'),
        'tenant' => env('MICROSOFT_MAIL_TENANT', 'common'),
        'redirect_uri' => env(
            'MICROSOFT_MAIL_REDIRECT_URI',
            rtrim((string) env('APP_URL', 'http://localhost'), '/') . '/api/v1/email-accounts/oauth/microsoft/callback',
        ),
        'scopes' => array_values(array_filter(array_map('trim', explode(',', (string) env(
            'MICROSOFT_MAIL_SCOPES',
            'openid,email,profile,offline_access,https://graph.microsoft.com/Mail.ReadWrite,https://graph.microsoft.com/Mail.Send,https://graph.microsoft.com/User.Read',
        ))))),
    ],

    'zoho_mail' => [
        'client_id' => env('ZOHO_MAIL_CLIENT_ID'),
        'client_secret' => env('ZOHO_MAIL_CLIENT_SECRET'),
        'datacenter' => env('ZOHO_MAIL_DATACENTER', 'com'),
        'redirect_uri' => env(
            'ZOHO_MAIL_REDIRECT_URI',
            rtrim((string) env('APP_URL', 'http://localhost'), '/') . '/api/v1/email-accounts/oauth/zoho/callback',
        ),
        'scopes' => array_values(array_filter(array_map('trim', explode(',', (string) env(
            'ZOHO_MAIL_SCOPES',
            'ZohoMail.messages.ALL,ZohoMail.accounts.READ',
        ))))),
    ],

    // Custom IMAP/SMTP availability (connect form + inbox sync). Inbound IMAP (993)
    // works on the droplet; outbound SMTP is handled by the settings below.
    'email_accounts' => [
        'imap_smtp_enabled' => filter_var(
            env('EMAIL_IMAP_SMTP_ENABLED', 'true'),
            FILTER_VALIDATE_BOOL,
        ),

        // Outbound SMTP ports our host blocks. DigitalOcean blocks 25, 465 and
        // 587 and will not lift it. Sends on these ports fail at once with a
        // clear message instead of timing out. Set to "" where SMTP is open.
        'smtp_blocked_ports' => array_values(array_filter(array_map(
            'intval',
            explode(',', (string) env('EMAIL_SMTP_BLOCKED_PORTS', '25,465,587')),
        ))),

        // Temporary per-account option for IMAP/SMTP mailboxes: send CRM email
        // through the platform mailer as "<Name> via Factory23" with Reply-To
        // set to the user (a copy goes to their Sent folder over IMAP).
        'platform_send' => [
            'enabled' => filter_var(env('CRM_PLATFORM_SEND_ENABLED', 'true'), FILTER_VALIDATE_BOOL),
            'mailer' => env('CRM_PLATFORM_SEND_MAILER', 'resend'),
            'from_address' => env('CRM_PLATFORM_FROM_ADDRESS', 'crm@thefactory23.com'),
            'brand' => env('CRM_PLATFORM_SENDER_BRAND', 'Factory23'),
            // Reply routing. When set (e.g. reply.thefactory23.com), each email is
            // sent from r-{token}@<reply_domain>, a domain whose MX points at Resend
            // inbound, so a reply that ignores Reply-To still reaches the CRM and is
            // forwarded to the user's mailbox. Empty: send from from_address.
            'reply_domain' => strtolower(trim((string) env('CRM_PLATFORM_REPLY_DOMAIN', ''))),
            // Resend webhook signing secret (whsec_...) for the email.received event.
            'inbound_webhook_secret' => env('RESEND_INBOUND_WEBHOOK_SECRET'),
            // Reading received emails needs a full-access Resend key; the default
            // sending key is send-only.
            'inbound_api_key' => env('RESEND_INBOUND_API_KEY', env('RESEND_API_KEY')),
        ],
    ],

    'mapbox' => [
        // Use a server-side token when available, fallback keeps local/dev parity.
        'access_token' => env('MAPBOX_ACCESS_TOKEN', env('NEXT_PUBLIC_MAPBOX_TOKEN')),
        // Secret token for server-side reverse geocoding of field stops (precise addresses).
        // MAPBOX_SECRET_TOKEN is not used: the current one lacks geocoding scope (403).
        'server_token' => env('MAPBOX_SERVER_TOKEN', env('MAPBOX_ACCESS_TOKEN', env('MAPBOX_PUBLIC_TOKEN'))),
    ],

    'ai' => [
        // Env default only — runtime stack is overridden by platform_settings.ai.stack when set.
        'stack' => env('AI_STACK', 'glm'),
        'provider' => env('AI_PROVIDER', 'openai'),
        'fallback_provider' => env('AI_FALLBACK_PROVIDER', 'claude'),
        'default_model' => env('AI_DEFAULT_MODEL', 'auto'),
        'exec_model' => env('AI_EXEC_MODEL', 'auto'),
        'analyst_model' => env('AI_ANALYST_MODEL', 'auto'),
        'request_timeout_ms' => (int) env('AI_REQUEST_TIMEOUT_MS', 30000),
        'max_tokens' => (int) env('AI_MAX_TOKENS', 4000),
        'router_model' => env('AI_ROUTER_MODEL', 'auto'),
        'provider_skip_ttl_seconds' => (int) env('AI_PROVIDER_SKIP_TTL', 300),
        'enable_hybrid_router' => filter_var(env('AI_ENABLE_HYBRID_ROUTER', true), FILTER_VALIDATE_BOOL),
        'intent_routing_mode' => env('AI_INTENT_ROUTING_MODE', 'rules_first'),
        'enable_read_synthesis' => filter_var(env('AI_ENABLE_READ_SYNTHESIS', true), FILTER_VALIDATE_BOOL),
        'enable_streaming' => filter_var(env('AI_ENABLE_STREAMING', true), FILTER_VALIDATE_BOOL),
        'enable_actions' => filter_var(env('AI_ENABLE_ACTIONS', true), FILTER_VALIDATE_BOOL),
        'strict_confirmation_blocking' => filter_var(env('AI_STRICT_CONFIRMATION_BLOCKING', false), FILTER_VALIDATE_BOOL),
        'strict_confirmation_blocking_codes' => array_values(array_filter(array_map('trim', explode(',', (string) env(
            'AI_STRICT_CONFIRMATION_BLOCKING_CODES',
            'used_default_title,used_default_due_date',
        ))))),
        'monthly_org_credit_limit' => (int) env('AI_MONTHLY_ORG_CREDIT_LIMIT', 0),
        'pii_redaction_enabled' => filter_var(env('AI_PII_REDACTION_ENABLED', true), FILTER_VALIDATE_BOOL),
        'openai' => [
            'api_key' => env('OPENAI_API_KEY'),
            'base_url' => env('OPENAI_BASE_URL', 'https://api.openai.com/v1'),
            'model' => env('OPENAI_MODEL', env('AI_DEFAULT_MODEL', 'auto')),
            'audio_model' => env('OPENAI_AUDIO_MODEL', 'gpt-4o-mini-transcribe'),
            'vision_model' => env('OPENAI_VISION_MODEL', 'gpt-4o-mini'),
        ],
        'claude' => [
            'api_key' => env('ANTHROPIC_API_KEY'),
            'base_url' => env('ANTHROPIC_BASE_URL', 'https://api.anthropic.com/v1'),
            'model' => env('CLAUDE_MODEL', 'auto'),
            'version' => env('ANTHROPIC_VERSION', '2023-06-01'),
        ],
        'nvidia' => [
            'api_key' => env('NVIDIA_API_KEY'),
            'base_url' => env('NVIDIA_BASE_URL', 'https://integrate.api.nvidia.com/v1'),
            // Ceiling / analyst default. Hosted NIM often queues for a long time under load.
            'request_timeout_ms' => (int) env('NVIDIA_REQUEST_TIMEOUT_MS', 120000),
            // Intent routing must fail fast so rule-based routing can take over.
            'routing_timeout_ms' => (int) env('NVIDIA_ROUTING_TIMEOUT_MS', 15000),
            // Day-to-day Ask ELY; shorter than analyst so hung NIM does not block for 2 minutes.
            'operational_timeout_ms' => (int) env('NVIDIA_OPERATIONAL_TIMEOUT_MS', 60000),
            'analyst_timeout_ms' => (int) env('NVIDIA_ANALYST_TIMEOUT_MS', (int) env('NVIDIA_REQUEST_TIMEOUT_MS', 120000)),
            // Cap day-to-day chat completions; larger budgets slow large models further.
            'operational_max_tokens' => (int) env('NVIDIA_OPERATIONAL_MAX_TOKENS', 1000),
            // Nemotron models reason ("thinking") by default, which is slow and can consume
            // the whole token budget. Off by default; flip via env for analyst-grade output.
            'enable_thinking' => filter_var(env('NVIDIA_ENABLE_THINKING', false), FILTER_VALIDATE_BOOL),
            // Verified live on the hosted catalog (nano-8b pool hangs; ultra-253b is 404).
            'routing_model' => env('NVIDIA_ROUTING_MODEL', 'meta/llama-3.1-8b-instruct'),
            'exec_model' => env('NVIDIA_EXEC_MODEL', 'nvidia/llama-3.3-nemotron-super-49b-v1.5'),
            'analyst_model' => env('NVIDIA_ANALYST_MODEL', 'nvidia/llama-3.3-nemotron-super-49b-v1.5'),
        ],
        'glm' => [
            'api_key' => env('GLM_API_KEY'),
            'base_url' => env('GLM_BASE_URL', 'https://api.z.ai/api/paas/v4'),
            'request_timeout_ms' => (int) env('GLM_REQUEST_TIMEOUT_MS', 120000),
            'routing_timeout_ms' => (int) env('GLM_ROUTING_TIMEOUT_MS', 15000),
            'operational_timeout_ms' => (int) env('GLM_OPERATIONAL_TIMEOUT_MS', 90000),
            'analyst_timeout_ms' => (int) env('GLM_ANALYST_TIMEOUT_MS', (int) env('GLM_REQUEST_TIMEOUT_MS', 120000)),
            'operational_max_tokens' => (int) env('GLM_OPERATIONAL_MAX_TOKENS', 4000),
            'routing_model' => env('GLM_ROUTING_MODEL', 'glm-5'),
            'exec_model' => env('GLM_EXEC_MODEL', 'glm-5.2'),
            'analyst_model' => env('GLM_ANALYST_MODEL', 'glm-5.2'),
            // Speech-to-text (GLM-ASR). Long recordings are split into clips of
            // this many seconds, because the model only accepts short audio.
            'asr_model' => env('GLM_ASR_MODEL', 'glm-asr-2512'),
            'asr_max_seconds' => (int) env('GLM_ASR_MAX_SECONDS', 25),
            'asr_timeout_ms' => (int) env('GLM_ASR_TIMEOUT_MS', 60000),
        ],
        // Speech-to-text provider for ELY voice input, independent of the chat
        // stack: "auto" tries GLM-ASR first and falls back to OpenAI; "glm" or
        // "openai" use only that provider.
        'voice_provider' => env('AI_VOICE_PROVIDER', 'auto'),
        // After a timeout/unreachable, skip that vendor briefly so the next turn fails fast.
        'provider_timeout_skip_ttl_seconds' => (int) env('AI_PROVIDER_TIMEOUT_SKIP_TTL', 90),
        'admin' => [
            'spending_alert_usd' => (float) env('AI_ADMIN_SPENDING_ALERT_USD', 500),
        ],
    ],

    'vapid' => [
        'public_key' => env('VAPID_PUBLIC_KEY'),
        'private_key' => env('VAPID_PRIVATE_KEY'),
        'subject' => env('VAPID_SUBJECT', 'mailto:info@thefactory23.com'),
    ],

    'sales_engine' => [
        'api_url' => env('SALES_ENGINE_API_URL', 'https://api.salesengine.thefactory23.com'),
        // Must match Sales Engine FACTORY23_JWT_SECRET
        'jwt_secret' => env('SALES_ENGINE_JWT_SECRET', env('FACTORY23_JWT_SECRET')),
        // Must match Sales Engine FACTORY23_INTERNAL_TOKEN (Control approve → provision)
        'internal_token' => env('SALES_ENGINE_INTERNAL_TOKEN', env('FACTORY23_INTERNAL_TOKEN')),
        // Ops notification when a user requests Sales Engine access
        'access_request_notify_email' => env(
            'SALES_ENGINE_ACCESS_REQUEST_NOTIFY_EMAIL',
            env('ENTERPRISE_DEMO_NOTIFICATION_EMAIL', env('ADMIN_DEFAULT_EMAIL')),
        ),
    ],

];
