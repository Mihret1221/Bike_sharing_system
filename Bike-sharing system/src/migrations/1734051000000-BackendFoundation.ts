import type { MigrationInterface, QueryRunner } from "typeorm";

export class BackendFoundation1734051000000 implements MigrationInterface {
  name = "BackendFoundation1734051000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        phone_number varchar(20) NOT NULL UNIQUE,
        name varchar(100) NOT NULL,
        email varchar(255) UNIQUE,
        national_id varchar(255) NOT NULL UNIQUE,
        password_hash varchar(255),
        password_history json,
        gender varchar(10),
        date_of_birth date,
        kyc_photo text NOT NULL DEFAULT '',
        address jsonb,
        kyc_status boolean NOT NULL DEFAULT false,
        created_at timestamp NOT NULL DEFAULT now(),
        deleted_at timestamp
      );
      CREATE TABLE IF NOT EXISTS admins (
        id SERIAL PRIMARY KEY,
        name varchar(100) NOT NULL,
        email varchar(100) NOT NULL UNIQUE,
        password_hash varchar(100) NOT NULL,
        password_history json,
        role varchar(20) NOT NULL DEFAULT 'admin',
        created_at timestamp NOT NULL DEFAULT now(),
        CONSTRAINT admins_role_valid CHECK (role IN ('admin', 'subadmin', 'superadmin', 'maintenance'))
      );
      CREATE TABLE IF NOT EXISTS active_tokens (
        id SERIAL PRIMARY KEY,
        user_id integer NOT NULL,
        user_type varchar(10) NOT NULL CHECK (user_type IN ('user', 'admin')),
        jti varchar(255) NOT NULL UNIQUE,
        issued_at timestamp NOT NULL,
        expires_at timestamp NOT NULL,
        created_at timestamp NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS otp_logs (
        id SERIAL PRIMARY KEY,
        user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        otp_code varchar(6) NOT NULL,
        is_used boolean NOT NULL DEFAULT false,
        expires_at timestamp,
        created_at timestamp NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS login_attempts (
        id SERIAL PRIMARY KEY,
        user_id integer NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        failed_attempts integer NOT NULL DEFAULT 0,
        locked_until timestamp,
        last_attempt_at timestamp,
        created_at timestamp NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS kyc_sessions (
        id SERIAL PRIMARY KEY,
        state varchar(255) NOT NULL UNIQUE,
        "codeVerifier" varchar(255) NOT NULL,
        nonce varchar(255) NOT NULL,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS settings (
        id SERIAL PRIMARY KEY,
        fare_rate numeric(10,2) NOT NULL,
        payment_provider varchar(50) NOT NULL,
        created_at timestamp NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS qr_codes (
        id SERIAL PRIMARY KEY,
        qr_value varchar(255) NOT NULL UNIQUE,
        device_id varchar(50) NOT NULL,
        created_at timestamp NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS trips (
        id SERIAL PRIMARY KEY,
        user_id integer NOT NULL REFERENCES users(id),
        device_id varchar(50) NOT NULL,
        start_time timestamp NOT NULL,
        end_time timestamp,
        total_minutes integer,
        fare_rate numeric(10,2),
        total_fare numeric(10,2),
        payment_id integer
      );
      CREATE TABLE IF NOT EXISTS payments (
        id SERIAL PRIMARY KEY,
        trip_id integer NOT NULL REFERENCES trips(id),
        method varchar(20) NOT NULL CHECK (method IN ('telebirr', 'chapa')),
        amount numeric(10,2) NOT NULL CHECK (amount >= 0),
        status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed')),
        reference varchar(255) UNIQUE,
        created_at timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS bike_categories (
        id SERIAL PRIMARY KEY,
        name varchar(80) NOT NULL UNIQUE,
        description text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS bikes (
        id SERIAL PRIMARY KEY,
        bike_code varchar(50) NOT NULL UNIQUE,
        category_id integer REFERENCES bike_categories(id) ON DELETE SET NULL,
        status varchar(20) NOT NULL DEFAULT 'available'
          CHECK (status IN ('available', 'rented', 'maintenance', 'inactive')),
        condition varchar(20) NOT NULL DEFAULT 'good'
          CHECK (condition IN ('good', 'fair', 'damaged')),
        location varchar(255),
        latitude numeric(9,6),
        longitude numeric(9,6),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS fare_rules (
        id SERIAL PRIMARY KEY,
        name varchar(100) NOT NULL,
        currency varchar(3) NOT NULL DEFAULT 'ETB',
        unlock_fee numeric(10,2) NOT NULL DEFAULT 0 CHECK (unlock_fee >= 0),
        per_minute_rate numeric(10,2) NOT NULL CHECK (per_minute_rate >= 0),
        minimum_fare numeric(10,2) NOT NULL DEFAULT 0 CHECK (minimum_fare >= 0),
        is_active boolean NOT NULL DEFAULT true,
        effective_from timestamptz NOT NULL DEFAULT now(),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS maintenance_records (
        id SERIAL PRIMARY KEY,
        bike_id integer NOT NULL REFERENCES bikes(id),
        reporter_user_id integer REFERENCES users(id) ON DELETE SET NULL,
        assigned_admin_id integer REFERENCES admins(id) ON DELETE SET NULL,
        status varchar(20) NOT NULL DEFAULT 'reported'
          CHECK (status IN ('reported', 'in_progress', 'completed', 'rejected')),
        description text NOT NULL,
        resolution_note text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS identity_verifications (
        id SERIAL PRIMARY KEY,
        user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider varchar(40) NOT NULL,
        status varchar(24) NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending', 'verified', 'failed')),
        provider_reference varchar(255) UNIQUE,
        details jsonb,
        verified_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS notifications (
        id SERIAL PRIMARY KEY,
        user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type varchar(50) NOT NULL,
        message text NOT NULL,
        metadata jsonb,
        read_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        actor_id integer,
        actor_role varchar(20),
        action varchar(100) NOT NULL,
        entity varchar(80) NOT NULL,
        entity_id varchar(80),
        ip_address inet,
        details jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS receipts (
        id SERIAL PRIMARY KEY,
        payment_id integer NOT NULL UNIQUE REFERENCES payments(id),
        receipt_number varchar(80) NOT NULL UNIQUE,
        details jsonb NOT NULL,
        issued_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    await queryRunner.query(`
      ALTER TABLE qr_codes ADD COLUMN IF NOT EXISTS bike_id integer;
      ALTER TABLE qr_codes ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
      ALTER TABLE trips ADD COLUMN IF NOT EXISTS bike_id integer;
      ALTER TABLE trips ADD COLUMN IF NOT EXISTS status varchar(24) NOT NULL DEFAULT 'active';
      ALTER TABLE payments ADD COLUMN IF NOT EXISTS provider_transaction_id varchar(255);
      ALTER TABLE payments ADD COLUMN IF NOT EXISTS checkout_url varchar(1000);
      ALTER TABLE payments ADD COLUMN IF NOT EXISTS failure_reason varchar(500);
      ALTER TABLE payments ADD COLUMN IF NOT EXISTS verified_at timestamp;

      INSERT INTO bikes (bike_code, status, condition)
      SELECT devices.device_id,
             CASE WHEN EXISTS (
               SELECT 1 FROM trips active
               WHERE active.device_id = devices.device_id AND active.end_time IS NULL
             ) THEN 'rented' ELSE 'available' END,
             'good'
      FROM (
        SELECT device_id FROM qr_codes
        UNION
        SELECT device_id FROM trips
      ) devices
      ON CONFLICT (bike_code) DO NOTHING;

      UPDATE qr_codes q SET bike_id = b.id
      FROM bikes b WHERE q.device_id = b.bike_code AND q.bike_id IS NULL;
      UPDATE trips t SET bike_id = b.id,
        status = CASE WHEN t.end_time IS NULL THEN 'active'
          WHEN EXISTS (SELECT 1 FROM payments p WHERE p.trip_id = t.id AND p.status = 'paid') THEN 'completed'
          ELSE 'awaiting_payment' END
      FROM bikes b WHERE t.device_id = b.bike_code AND t.bike_id IS NULL;
    `);

    const fareSettings = await queryRunner.query(
      "SELECT fare_rate FROM settings ORDER BY created_at DESC LIMIT 1"
    ) as Array<{ fare_rate: string | number }>;
    if (!fareSettings.length) {
      const configuredRate = Number(process.env.DEFAULT_FARE_PER_MINUTE);
      if (!Number.isFinite(configuredRate) || configuredRate < 0) {
        throw new Error("Set DEFAULT_FARE_PER_MINUTE or add a settings row before running migrations");
      }
      await queryRunner.query(
        `INSERT INTO fare_rules (name, per_minute_rate) VALUES ($1, $2)`,
        ["Initial default rate", configuredRate]
      );
    } else {
      await queryRunner.query(
        `INSERT INTO fare_rules (name, per_minute_rate)
         SELECT $1, $2 WHERE NOT EXISTS (SELECT 1 FROM fare_rules)`,
        ["Migrated legacy rate", Number(fareSettings[0]!.fare_rate)]
      );
    }

    await queryRunner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'admins_role_enum') THEN
          ALTER TYPE admins_role_enum ADD VALUE IF NOT EXISTS 'maintenance';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_qr_codes_bike') THEN
          ALTER TABLE qr_codes ADD CONSTRAINT fk_qr_codes_bike
            FOREIGN KEY (bike_id) REFERENCES bikes(id) ON DELETE SET NULL;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_trips_bike') THEN
          ALTER TABLE trips ADD CONSTRAINT fk_trips_bike
            FOREIGN KEY (bike_id) REFERENCES bikes(id) ON DELETE RESTRICT;
        END IF;
      END $$;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_qr_codes_device_id ON qr_codes(device_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_trips_one_active_bike ON trips(bike_id) WHERE end_time IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_trips_one_active_user ON trips(user_id) WHERE end_time IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_reference ON payments(reference) WHERE reference IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_one_pending_per_trip ON payments(trip_id) WHERE status = 'pending';
      CREATE INDEX IF NOT EXISTS ix_bikes_status_location ON bikes(status, location);
      CREATE INDEX IF NOT EXISTS ix_maintenance_bike_status ON maintenance_records(bike_id, status);
      CREATE INDEX IF NOT EXISTS ix_notifications_user_created ON notifications(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS ix_audit_created_at ON audit_logs(created_at DESC);
      CREATE INDEX IF NOT EXISTS ix_fare_rules_active_effective ON fare_rules(is_active, effective_from DESC);
      CREATE INDEX IF NOT EXISTS ix_trips_user_start ON trips(user_id, start_time DESC);
      CREATE INDEX IF NOT EXISTS ix_payments_trip_status ON payments(trip_id, status);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS ix_payments_trip_status;
      DROP INDEX IF EXISTS ix_trips_user_start;
      DROP INDEX IF EXISTS ix_fare_rules_active_effective;
      DROP INDEX IF EXISTS ix_audit_created_at;
      DROP INDEX IF EXISTS ix_notifications_user_created;
      DROP INDEX IF EXISTS ix_maintenance_bike_status;
      DROP INDEX IF EXISTS ix_bikes_status_location;
      DROP INDEX IF EXISTS uq_trips_one_active_user;
      DROP INDEX IF EXISTS uq_trips_one_active_bike;
      DROP INDEX IF EXISTS uq_payments_one_pending_per_trip;
      DROP INDEX IF EXISTS uq_payments_reference;
      DROP INDEX IF EXISTS uq_qr_codes_device_id;
      ALTER TABLE payments DROP COLUMN IF EXISTS verified_at;
      ALTER TABLE payments DROP COLUMN IF EXISTS failure_reason;
      ALTER TABLE payments DROP COLUMN IF EXISTS checkout_url;
      ALTER TABLE payments DROP COLUMN IF EXISTS provider_transaction_id;
      ALTER TABLE trips DROP COLUMN IF EXISTS status;
      ALTER TABLE trips DROP COLUMN IF EXISTS bike_id;
      ALTER TABLE qr_codes DROP COLUMN IF EXISTS is_active;
      ALTER TABLE qr_codes DROP COLUMN IF EXISTS bike_id;
      DROP TABLE IF EXISTS receipts;
      DROP TABLE IF EXISTS audit_logs;
      DROP TABLE IF EXISTS notifications;
      DROP TABLE IF EXISTS identity_verifications;
      DROP TABLE IF EXISTS maintenance_records;
      DROP TABLE IF EXISTS fare_rules;
      DROP TABLE IF EXISTS bikes;
      DROP TABLE IF EXISTS bike_categories;
    `);
  }
}
