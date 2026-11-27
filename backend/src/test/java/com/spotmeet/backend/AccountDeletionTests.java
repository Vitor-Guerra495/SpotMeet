package com.spotmeet.backend;

import com.spotmeet.backend.controller.UserController;
import com.spotmeet.backend.exception.GlobalExceptionHandler;
import com.spotmeet.backend.model.*;
import com.spotmeet.backend.model.AccessRequest.AccessRequestStatus;
import com.spotmeet.backend.model.CommitteeMember.CommitteeMembershipStatus;
import com.spotmeet.backend.model.OrganizationInvitation.InvitationStatus;
import com.spotmeet.backend.repository.*;
import com.spotmeet.backend.service.AccountDeletionService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

// Deletion of the account by the person; what other screens show for a deleted account is checked in the same rules.
class AccountDeletionTests {
    private final PasswordEncoder encoder = new BCryptPasswordEncoder(4);
    private User ana;
    private UserRepository users;
    private OrganizationRepository organizations;
    private AccessRequestRepository requests;
    private OrganizationInvitationRepository invitations;
    private CommitteeMemberRepository committeeMembers;
    private MeetingParticipantRepository participants;
    private UserProfilePhotoRepository photos;
    private AuditLogRepository audit;
    private AccountDeletionService service;
    private AccessRequest pendingRequest, approvedRequest;
    private CommitteeMember pendingInvite, activeMembership;
    private MeetingParticipant futureInvitation;
    private UserProfilePhoto photo;

    @BeforeEach void setUp() {
        ana = person(1L, "Ana Souza", "ana@example.com", "USER");
        ana.setPhone("11999990000"); ana.setBio("Tesoureira."); ana.setPassword(encoder.encode("Senha1"));
        ana.setRecoveryToken("hash"); ana.setPendingNewEmail("nova@example.com");
        users = mock(UserRepository.class); organizations = mock(OrganizationRepository.class);
        requests = mock(AccessRequestRepository.class); invitations = mock(OrganizationInvitationRepository.class);
        committeeMembers = mock(CommitteeMemberRepository.class); participants = mock(MeetingParticipantRepository.class);
        photos = mock(UserProfilePhotoRepository.class); audit = mock(AuditLogRepository.class);
        when(users.findByEmailForUpdate(anyString())).thenAnswer(call ->
                call.getArgument(0).equals(ana.getEmail()) ? Optional.of(ana) : Optional.empty());

        pendingRequest = request(AccessRequestStatus.PENDING); approvedRequest = request(AccessRequestStatus.APPROVED);
        when(requests.findByUserId(1L)).thenReturn(List.of(pendingRequest, approvedRequest));
        when(invitations.findByUserIdAndStatus(1L, InvitationStatus.PENDING)).thenReturn(List.of(new OrganizationInvitation()));
        pendingInvite = membership(CommitteeMembershipStatus.PENDING_USER_ACCEPTANCE);
        activeMembership = membership(CommitteeMembershipStatus.ACTIVE);
        when(committeeMembers.findByUserId(1L)).thenReturn(List.of(pendingInvite, activeMembership));
        futureInvitation = new MeetingParticipant();
        when(participants.findByUserIdAndMeetingStartsAtAfter(eq(1L), any())).thenReturn(List.of(futureInvitation));
        photo = new UserProfilePhoto();
        when(photos.findByUserId(1L)).thenReturn(Optional.of(photo));

        service = new AccountDeletionService();
        ReflectionTestUtils.setField(service, "userRepo", users);
        ReflectionTestUtils.setField(service, "organizationRepo", organizations);
        ReflectionTestUtils.setField(service, "accessRequestRepo", requests);
        ReflectionTestUtils.setField(service, "invitationRepo", invitations);
        ReflectionTestUtils.setField(service, "committeeMemberRepo", committeeMembers);
        ReflectionTestUtils.setField(service, "participantRepo", participants);
        ReflectionTestUtils.setField(service, "photoRepo", photos);
        ReflectionTestUtils.setField(service, "auditLogRepo", audit);
        ReflectionTestUtils.setField(service, "passwordEncoder", encoder);
    }

    private static User person(Long id, String name, String email, String role) {
        User user = new User(); user.setId(id); user.setName(name); user.setEmail(email); user.setRole(role); user.setEmailVerified(true);
        return user;
    }

    private AccessRequest request(AccessRequestStatus status) {
        AccessRequest request = new AccessRequest(); request.setUser(ana); request.setStatus(status);
        return request;
    }

    private CommitteeMember membership(CommitteeMembershipStatus status) {
        CommitteeMember member = new CommitteeMember(); member.setUser(ana); member.setStatus(status);
        return member;
    }

    @SuppressWarnings("unchecked")
    private <T> List<T> deleted(org.springframework.data.repository.CrudRepository<T, Long> repository) {
        ArgumentCaptor<Iterable<T>> captor = ArgumentCaptor.forClass(Iterable.class);
        verify(repository).deleteAll(captor.capture());
        List<T> list = new ArrayList<>();
        captor.getValue().forEach(list::add);
        return list;
    }

    @Test
    void theAccountIsAnonymizedAndEverySessionEnds() {
        Instant before = Instant.now().minusMillis(1);
        service.deleteAccount("ana@example.com", " EXCLUIR ");

        assertEquals("Usuário excluído", ana.getName());
        assertEquals("excluido-1@spotmeet.invalid", ana.getEmail());
        assertNull(ana.getPhone()); assertNull(ana.getBio());
        assertNull(ana.getRecoveryToken()); assertNull(ana.getPendingNewEmail());
        assertFalse(encoder.matches("Senha1", ana.getPassword()), "the old password no longer works");
        assertFalse(ana.isEnabled(), "an account that is not enabled has its tokens refused");
        assertTrue(ana.isDeleted());
        assertFalse(ana.getTokensValidAfter().isBefore(before), "tokens issued before the deletion stop working");
        verify(users).save(ana);

        assertEquals(List.of(pendingRequest), deleted(requests), "the approved request stays in the history");
        assertEquals(1, deleted(invitations).size());
        assertEquals(List.of(pendingInvite), deleted(committeeMembers), "the active membership stays as Usuário excluído");
        assertEquals(List.of(futureInvitation), deleted(participants));
        verify(photos).delete(photo);
        ArgumentCaptor<AuditLog> log = ArgumentCaptor.forClass(AuditLog.class);
        verify(audit).save(log.capture());
        assertEquals("ACCOUNT_DELETED", log.getValue().getAction());
        assertFalse(log.getValue().getDetails().contains("ana@example.com"), "the audit keeps no personal data");
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "excluir", "EXCLUI", "Excluir conta"})
    void theWordMustBeTypedExactly(String typed) {
        IllegalArgumentException error = assertThrows(IllegalArgumentException.class, () -> service.deleteAccount("ana@example.com", typed));
        assertEquals("Digite EXCLUIR para confirmar a exclusão da conta.", error.getMessage());
        assertEquals("Ana Souza", ana.getName());
        verify(users, never()).save(any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"ADMIN", "SYSADMIN"})
    void theSystemAdministratorCannotDeleteTheAccount(String role) {
        ana.setRole(role);
        IllegalStateException error = assertThrows(IllegalStateException.class, () -> service.deleteAccount("ana@example.com", "EXCLUIR"));
        assertEquals("A conta do administrador do sistema não pode ser excluída.", error.getMessage());
        verify(users, never()).save(any());
    }

    @Test
    void anOwnerPassesTheOrganizationOnFirst() {
        when(organizations.existsByOwnerId(1L)).thenReturn(true);
        IllegalStateException error = assertThrows(IllegalStateException.class, () -> service.deleteAccount("ana@example.com", "EXCLUIR"));
        assertEquals("Você é dono de uma organização. Passe a posse para outra pessoa ou exclua a organização antes de excluir a conta.", error.getMessage());
        verify(users, never()).save(any());
        verify(requests, never()).deleteAll(any());
    }

    @Test
    void theRouteAnswersWithTheMessageOfEachCase() throws Exception {
        UserController controller = new UserController();
        ReflectionTestUtils.setField(controller, "accountDeletionService", service);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(controller).setControllerAdvice(new GlobalExceptionHandler()).build();
        UsernamePasswordAuthenticationToken session = new UsernamePasswordAuthenticationToken("ana@example.com", null, List.of());

        mvc.perform(delete("/api/users/me").principal(session).contentType(MediaType.APPLICATION_JSON).content("{\"confirmation\":\"excluir\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Digite EXCLUIR para confirmar a exclusão da conta."));
        mvc.perform(delete("/api/users/me").principal(session).contentType(MediaType.APPLICATION_JSON).content("{\"confirmation\":\"EXCLUIR\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Conta excluída."));
        assertTrue(ana.isDeleted());
    }
}
