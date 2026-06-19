CREATE TABLE contact_messages (
    id         BIGSERIAL PRIMARY KEY,
    first_name VARCHAR(255) NOT NULL,
    last_name  VARCHAR(255) NOT NULL DEFAULT '',
    email      VARCHAR(255) NOT NULL,
    phone      VARCHAR(50),
    department VARCHAR(100),
    message    TEXT NOT NULL,
    is_read    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
