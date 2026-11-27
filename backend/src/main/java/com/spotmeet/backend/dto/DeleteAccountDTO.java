package com.spotmeet.backend.dto;

/** Body of DELETE /api/users/me: the word typed by the person to confirm the deletion. */
public class DeleteAccountDTO {

    private String confirmation;

    public DeleteAccountDTO() {}

    public DeleteAccountDTO(String confirmation) {
        this.confirmation = confirmation;
    }

    public String getConfirmation() { return confirmation; }
    public void setConfirmation(String confirmation) { this.confirmation = confirmation; }
}
