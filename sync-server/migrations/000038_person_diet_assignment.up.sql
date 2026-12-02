ALTER TABLE dietary_profiles
    ADD CONSTRAINT dietary_profiles_owner_id_unique UNIQUE (user_id, id);

ALTER TABLE person_profiles
    ADD COLUMN dietary_profile_id TEXT,
    ADD CONSTRAINT person_profiles_owned_diet_fk
        FOREIGN KEY (user_id, dietary_profile_id)
        REFERENCES dietary_profiles (user_id, id)
        ON DELETE SET NULL (dietary_profile_id);

CREATE INDEX idx_person_profiles_owned_diet
    ON person_profiles (user_id, dietary_profile_id)
    WHERE dietary_profile_id IS NOT NULL;
