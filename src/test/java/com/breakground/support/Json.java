package com.breakground.support;

import com.jayway.jsonpath.JsonPath;
import org.springframework.test.web.servlet.MvcResult;

public final class Json {
    private Json() {}

    public static <T> T read(MvcResult result, String path) throws Exception {
        return JsonPath.read(result.getResponse().getContentAsString(), path);
    }
}
