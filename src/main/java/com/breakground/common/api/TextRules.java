package com.breakground.common.api;

/** 사용자 입력 문자열 검사. 길이는 Unicode 코드 포인트로 센다. */
public final class TextRules {
    private TextRules() {}

    /**
     * 앞뒤 공백을 지운 뒤 길이, 제어 문자, 보이는 글자 유무를 검사한다.
     * @return 검사를 통과한 문자열, 실패하면 null
     */
    public static String clean(String raw, int maxCodePoints, boolean allowLineBreaks) {
        if (raw == null) {
            return null;
        }
        String text = raw.strip();
        int length = text.codePointCount(0, text.length());
        if (length < 1 || length > maxCodePoints) {
            return null;
        }
        boolean visible = false;
        for (int i = 0; i < text.length(); ) {
            int cp = text.codePointAt(i);
            i += Character.charCount(cp);
            int type = Character.getType(cp);
            if (type == Character.CONTROL) {
                if (!(allowLineBreaks && (cp == '\n' || cp == '\r' || cp == '\t'))) {
                    return null;
                }
            } else if (type == Character.SURROGATE || type == Character.UNASSIGNED || type == Character.PRIVATE_USE) {
                return null;
            } else if (type != Character.FORMAT && !Character.isWhitespace(cp) && !Character.isSpaceChar(cp)) {
                visible = true;
            }
        }
        return visible ? text : null;
    }
}
