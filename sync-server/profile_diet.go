package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"

	"github.com/jackc/pgx/v5/pgconn"
)

var errInvalidProfileDiet = errors.New("dietaryProfileId must be null or identify a dietary profile owned by this account")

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
	DietaryProfileID **string `json:"dietaryProfileId,omitempty"`
}

func profileResponse(r *http.Request, p *PersonProfile) personProfileResponse {
	out := personProfileResponse{PersonProfile: p}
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
	if errors.Is(err, errInvalidProfileDiet) {
		writeError(w, http.StatusBadRequest, errInvalidProfileDiet.Error())
		return
	}
	writeError(w, http.StatusInternalServerError, fallback)
}
