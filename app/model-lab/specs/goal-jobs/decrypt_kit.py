import sys, hashlib, hmac
key = bytes.fromhex(sys.argv[1]); b = open(sys.argv[2], 'rb').read()
assert b[:4] == b'GJK1'; nonce, tag, ct = b[4:20], b[20:52], b[52:]
assert hmac.compare_digest(tag, hmac.new(key, nonce + ct, hashlib.sha256).digest()), 'bad key or damaged file'
ks = bytearray(); i = 0
while len(ks) < len(ct): ks += hashlib.sha256(key + nonce + i.to_bytes(8, 'big')).digest(); i += 1
open(sys.argv[3], 'wb').write(bytes(x ^ y for x, y in zip(ct, ks)))
