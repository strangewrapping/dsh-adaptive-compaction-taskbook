function hex = sc_sha256(text)
%SC_SHA256 Lower-case SHA-256 of UTF-8 text using the JDK bundled with MATLAB.
md = java.security.MessageDigest.getInstance('SHA-256');
bytes = md.digest(java.lang.String(text).getBytes('UTF-8'));
h = typecast(bytes, 'uint8');
hex = lower(reshape(dec2hex(h, 2).', 1, []));
end
