package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

var errInvalidProfileDiet = errors.New("dietaryProfileId must be null or identify a dietary profile owned by this account")
var errInvalidProfileRevision = errors.New("expectedRevision must be an RFC3339 timestamp with microsecond precision")
var errProfileConflict = errors.New("profile has changed; reload before saving")

func (req *CreateProfileRequest) profileExpectedRevision() (*time.Time, error) {
	if req.ExpectedRevision == nil {
		return nil, nil
	}
	raw := *req.ExpectedRevision
	// time.Parse silently truncates fractions beyond nanoseconds. Check the
	// original digits first so a finer-than-microsecond value cannot alias a
	// valid stored revision; extra zero digits still denote the same instant.
	if decimal := strings.IndexAny(raw, ".,"); decimal >= 0 {
		fraction := raw[decimal+1:]
		end := 0
		for end < len(fraction) && fraction[end] >= '0' && fraction[end] <= '9' {
			end++
		}
		if end > 6 && strings.Trim(fraction[6:end], "0") != "" {
			return nil, errInvalidProfileRevision
		}
	}
	revision, err := time.Parse(time.RFC3339Nano, raw)
	// PostgreSQL stores microseconds. Reject finer values instead of letting
	// the driver truncate them into a different, potentially matching revision.
	if err != nil || revision.Nanosecond()%1000 != 0 {
		return nil, errInvalidProfileRevision
	}
	revision = revision.UTC()
	return &revision, nil
}

// The raw field distinguishes a legacy full update (omitted) from a clear (null).
func (req *CreateProfileRequest) profileDietID() (*string, error) {
	var id *string
	if len(req.DietaryProfileID) != 0 {
		if err := json.Unmarshal(req.DietaryProfileID, &id); err != nil || (id != nil && *id == "") {
			return nil, errInvalidProfileDiet
		}
	}
	return id, nil
}

func profileDietWriteError(err error) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23503" && pgErr.ConstraintName == "person_profiles_owned_diet_fk" {
		return errInvalidProfileDiet
	}
	return err
}

// Keep diet references out of other serializers such as portable transfers.
// The outer pointer allows scoped responses to omit the field entirely, while
// authorized callers receive an explicit null when no diet is assigned.
type personProfileResponse struct {
	*PersonProfile
	Revision         string   `json:"revision"`
	DietaryProfileID **string `json:"dietaryProfileId,omitempty"`
}

func profileResponse(r *http.Request, p *PersonProfile) personProfileResponse {
	out := personProfileResponse{PersonProfile: p, Revision: p.UpdatedAt.UTC().Format(time.RFC3339Nano)}
	key := personalKeyFromContext(r)
	if key == nil || (slices.Contains(key.Key.Scopes, "profiles:read") && slices.Contains(key.Key.Scopes, "dietary:read")) {
		out.DietaryProfileID = &p.DietaryProfileID
	}
	return out
}

func allowProfileDietWrite(w http.ResponseWriter, r *http.Request, req *CreateProfileRequest) bool {
	// The dispatcher has already checked profiles:write for create/update.
	if key := personalKeyFromContext(r); len(req.DietaryProfileID) != 0 && key != nil && !slices.Contains(key.Key.Scopes, "dietary:read") {
		denyPersonalKey(w)
		return false
	}
	return true
}

func writeProfileError(w http.ResponseWriter, err error, fallback string) {
	if errors.Is(err, errProfileConflict) {
		writeJSON(w, http.StatusConflict, map[string]any{"ok": false, "code": "profile_conflict", "error": errProfileConflict.Error()})
		return
	}
	if errors.Is(err, errInvalidProfileRevision) {
		writeError(w, http.StatusBadRequest, errInvalidProfileRevision.Error())
		return
	}
	if errors.Is(err, errInvalidProfileDiet) {
		writeError(w, http.StatusBadRequest, errInvalidProfileDiet.Error())
		return
	}
	writeError(w, http.StatusInternalServerError, fallback)
}
