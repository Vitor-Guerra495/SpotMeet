package com.spotmeet.backend.dto;

import jakarta.validation.constraints.Size;

/**
 * Text of the minutes. A draft can be saved incomplete; topics and decisions are required to send it.
 * The tie rule is read when sending: true approves a tie, false or absent rejects it.
 */
public class MinutesRequestDTO {

    @Size(max = 4000, message = "Os assuntos tratados podem ter até 4000 caracteres.")
    private String topics;

    @Size(max = 4000, message = "As decisões tomadas podem ter até 4000 caracteres.")
    private String decisions;

    @Size(max = 2000, message = "As observações podem ter até 2000 caracteres.")
    private String notes;

    private Boolean tieApproves;

    public MinutesRequestDTO() {}

    public String getTopics() { return topics; }
    public void setTopics(String topics) { this.topics = topics; }

    public String getDecisions() { return decisions; }
    public void setDecisions(String decisions) { this.decisions = decisions; }

    public String getNotes() { return notes; }
    public void setNotes(String notes) { this.notes = notes; }

    public Boolean getTieApproves() { return tieApproves; }
    public void setTieApproves(Boolean tieApproves) { this.tieApproves = tieApproves; }
}
