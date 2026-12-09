package com.breakground.auth;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class AuthPropertiesTest {
    @Test
    void devLoginCannotBeEnabledOnAnHttpsPublicSite() {
        assertThrows(IllegalStateException.class,
                () -> new AuthProperties("https://breakdoze.com", true, null, null, null, null));
        assertDoesNotThrow(() -> new AuthProperties("https://breakdoze.com", false, null, null, null, null));
        assertDoesNotThrow(() -> new AuthProperties("http://127.0.0.1:13000", true, null, null, null, null));
    }

    @Test
    void publicUrlMustNotEndWithSlash() {
        assertThrows(IllegalArgumentException.class,
                () -> new AuthProperties("https://breakdoze.com/", false, null, null, null, null));
    }
}
