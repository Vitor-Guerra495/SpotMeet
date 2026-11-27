package com.spotmeet.backend.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Question of a new vote, with an optional description and the options chosen by the president. */
public class PollRequestDTO {

    @NotBlank(message = "Escreva a pergunta da votação.")
    @Size(max = 150, message = "A pergunta pode ter até 150 caracteres.")
    private String question;

    @Size(max = 500, message = "A descrição pode ter até 500 caracteres.")
    private String description;

    // Without them the vote is nominal, without change and without partial result, as before the options.
    private boolean secret;
    private boolean allowVoteChange;
    private boolean showPartialResult;

    public PollRequestDTO() {}

    public String getQuestion() { return question; }
    public void setQuestion(String question) { this.question = question; }

    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }

    public boolean isSecret() { return secret; }
    public void setSecret(boolean secret) { this.secret = secret; }

    public boolean isAllowVoteChange() { return allowVoteChange; }
    public void setAllowVoteChange(boolean allowVoteChange) { this.allowVoteChange = allowVoteChange; }

    public boolean isShowPartialResult() { return showPartialResult; }
    public void setShowPartialResult(boolean showPartialResult) { this.showPartialResult = showPartialResult; }
}
