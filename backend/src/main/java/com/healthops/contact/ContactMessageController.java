package com.healthops.contact;

import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import java.util.List;
import java.util.Map;

@RestController
public class ContactMessageController {

    private final ContactMessageRepository repo;

    public ContactMessageController(ContactMessageRepository repo) {
        this.repo = repo;
    }

    /** Public: submit a contact message */
    @PostMapping("/api/public/contact")
    public ResponseEntity<?> submit(@RequestBody ContactRequest req) {
        if (req.firstName() == null || req.firstName().isBlank())
            return ResponseEntity.badRequest().body(Map.of("message", "First name is required"));
        if (req.email() == null || req.email().isBlank())
            return ResponseEntity.badRequest().body(Map.of("message", "Email is required"));
        if (req.message() == null || req.message().isBlank())
            return ResponseEntity.badRequest().body(Map.of("message", "Message is required"));

        ContactMessage msg = ContactMessage.builder()
            .firstName(req.firstName().trim())
            .lastName(req.lastName() != null ? req.lastName().trim() : "")
            .email(req.email().trim().toLowerCase())
            .phone(req.phone() != null ? req.phone().trim() : null)
            .department(req.department())
            .message(req.message().trim())
            .build();

        ContactMessage saved = repo.save(msg);
        return ResponseEntity.ok(Map.of(
            "message", "Your message has been received. We will contact you shortly!",
            "id", saved.getId()
        ));
    }

    // ── Admin endpoints ───────────────────────────────────────────────────────

    @GetMapping("/api/admin/messages")
    @PreAuthorize("hasRole('ADMIN')")
    public List<ContactMessage> adminGetMessages() {
        return repo.findAllByOrderByCreatedAtDesc();
    }

    @PutMapping("/api/admin/messages/{id}/read")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> adminMarkRead(@PathVariable Long id) {
        return repo.findById(id).map(m -> {
            m.setRead(true);
            repo.save(m);
            return ResponseEntity.ok(Map.of("message", "Marked as read"));
        }).orElse(ResponseEntity.notFound().build());
    }

    @DeleteMapping("/api/admin/messages/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> adminDelete(@PathVariable Long id) {
        if (!repo.existsById(id)) return ResponseEntity.notFound().build();
        repo.deleteById(id);
        return ResponseEntity.ok(Map.of("message", "Deleted"));
    }

    // ── Receptionist endpoints ────────────────────────────────────────────────

    @GetMapping("/api/reception/messages")
    @PreAuthorize("hasAnyRole('RECEPTIONIST','ADMIN')")
    public List<ContactMessage> receptionGetMessages() {
        return repo.findAllByOrderByCreatedAtDesc();
    }

    @PutMapping("/api/reception/messages/{id}/read")
    @PreAuthorize("hasAnyRole('RECEPTIONIST','ADMIN')")
    public ResponseEntity<?> receptionMarkRead(@PathVariable Long id) {
        return repo.findById(id).map(m -> {
            m.setRead(true);
            repo.save(m);
            return ResponseEntity.ok(Map.of("message", "Marked as read"));
        }).orElse(ResponseEntity.notFound().build());
    }

    public record ContactRequest(
        String firstName,
        String lastName,
        String email,
        String phone,
        String department,
        String message
    ) {}
}
