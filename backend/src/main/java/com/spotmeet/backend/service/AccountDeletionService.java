package com.spotmeet.backend.service;

import com.spotmeet.backend.model.AccessRequest.AccessRequestStatus;
import com.spotmeet.backend.model.AuditLog;
import com.spotmeet.backend.model.CommitteeMember.CommitteeMembershipStatus;
import com.spotmeet.backend.model.OrganizationInvitation.InvitationStatus;
import com.spotmeet.backend.model.User;
import com.spotmeet.backend.repository.AccessRequestRepository;
import com.spotmeet.backend.repository.AuditLogRepository;
import com.spotmeet.backend.repository.CommitteeMemberRepository;
import com.spotmeet.backend.repository.MeetingParticipantRepository;
import com.spotmeet.backend.repository.OrganizationInvitationRepository;
import com.spotmeet.backend.repository.OrganizationRepository;
import com.spotmeet.backend.repository.UserProfilePhotoRepository;
import com.spotmeet.backend.repository.UserRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

/**
 * Deletion of the account by the person (Ajustes). The row stays, because meetings, minutes, votes and the audit
 * point to it: the personal data is erased, the name becomes "Usuário excluído" and the e-mail is free for a new
 * account. Organizations and committees keep the person under that name; every session ends at once.
 */
@Service
public class AccountDeletionService {

    public static final String CONFIRMATION = "EXCLUIR";
    public static final String DELETED_NAME = "Usuário excluído";

    @Autowired private UserRepository userRepo;
    @Autowired private OrganizationRepository organizationRepo;
    @Autowired private AccessRequestRepository accessRequestRepo;
    @Autowired private OrganizationInvitationRepository invitationRepo;
    @Autowired private CommitteeMemberRepository committeeMemberRepo;
    @Autowired private MeetingParticipantRepository participantRepo;
    @Autowired private UserProfilePhotoRepository photoRepo;
    @Autowired private AuditLogRepository auditLogRepo;
    @Autowired private PasswordEncoder passwordEncoder;

    @Transactional
    public void deleteAccount(String email, String confirmation) {
        if (confirmation == null || !CONFIRMATION.equals(confirmation.trim())) {
            throw new IllegalArgumentException("Digite EXCLUIR para confirmar a exclusão da conta.");
        }
        User user = userRepo.findByEmailForUpdate(email)
                .orElseThrow(() -> new IllegalArgumentException("Usuário não encontrado."));
        if (!"USER".equals(user.getRole())) {
            throw new IllegalStateException("A conta do administrador do sistema não pode ser excluída.");
        }
        // An organization always has an owner, so the ownership moves (or the organization goes) first.
        if (organizationRepo.existsByOwnerId(user.getId())) {
            throw new IllegalStateException("Você é dono de uma organização. Passe a posse para outra pessoa ou exclua a organização antes de excluir a conta.");
        }
        Long id = user.getId();
        LocalDateTime now = LocalDateTime.now();

        // What still waits for an answer would show a person who can no longer answer.
        accessRequestRepo.deleteAll(accessRequestRepo.findByUserId(id).stream()
                .filter(request -> request.getStatus() == AccessRequestStatus.PENDING).toList());
        invitationRepo.deleteAll(invitationRepo.findByUserIdAndStatus(id, InvitationStatus.PENDING));
        committeeMemberRepo.deleteAll(committeeMemberRepo.findByUserId(id).stream()
                .filter(member -> member.getStatus() == CommitteeMembershipStatus.PENDING_USER_ACCEPTANCE
                        || member.getStatus() == CommitteeMembershipStatus.PENDING_LEADER_APPROVAL).toList());
        participantRepo.deleteAll(participantRepo.findByUserIdAndMeetingStartsAtAfter(id, now));
        photoRepo.findByUserId(id).ifPresent(photoRepo::delete);

        user.setName(DELETED_NAME);
        user.setEmail("excluido-" + id + User.DELETED_EMAIL_DOMAIN);
        user.setPhone(null);
        user.setBio(null);
        user.setPassword(passwordEncoder.encode(UUID.randomUUID().toString()));
        user.setEmailVerified(false);
        user.setVerificationToken(null);
        user.setVerificationTokenExpiresAt(null);
        user.setRecoveryToken(null);
        user.setRecoveryTokenExpiresAt(null);
        user.setCurrentEmailChangeToken(null);
        user.setCurrentEmailChangeTokenExpiresAt(null);
        user.setPendingNewEmail(null);
        user.setNewEmailToken(null);
        user.setNewEmailTokenExpiresAt(null);
        user.setDeletedAt(now);
        // Tokens issued until now stop working on every device.
        user.setTokensValidAfter(Instant.now().truncatedTo(ChronoUnit.MILLIS));
        userRepo.save(user);

        auditLogRepo.save(new AuditLog(user, "ACCOUNT_DELETED", "Conta excluída pela própria pessoa | Usuário ID: " + id));
    }
}
