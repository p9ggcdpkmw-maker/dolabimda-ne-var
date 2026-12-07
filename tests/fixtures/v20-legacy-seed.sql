-- v20 verisi: eski SHA-256 parola (salt:password), düz metin kodlar, düz metin oturum, ilk kullanıcı admin
INSERT INTO users (id,email,name,password_hash,password_salt,email_verified,verify_code,reset_code,role,created_at,updated_at)
 VALUES ('usr_legacy1','eski@test.local','Eski Kullanici','58f1c76c9077fbc43dfdf2603f29e8f26a678aae8f4925c179a82cded3e7fbcc','salt1234',1,'123456','654321','platform_admin','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z');
INSERT INTO kitchens (id,name,type,owner_id,state_json,updated_at,created_at)
 VALUES ('k_legacy_personal','Eski Mutfak','personal','usr_legacy1','{"fridge":[{"name":"Süt","qty":2,"unit":"lt","storage":"fridge","batches":[{"id":"b-leg1","qty":2,"expiryDate":"2027-01-01"}]}],"shopping":[{"id":"s-leg","name":"Ekmek","cat":"Fırın & Hamur"}]}','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z');
INSERT INTO kitchen_members (kitchen_id,user_id,role,status,joined_at) VALUES ('k_legacy_personal','usr_legacy1','kitchen_admin','active','2026-01-01T00:00:00Z');
INSERT INTO user_sessions (token,user_id,expires_at,created_at) VALUES ('plain-old-token','usr_legacy1','2030-01-01T00:00:00Z','2026-01-01T00:00:00Z');
