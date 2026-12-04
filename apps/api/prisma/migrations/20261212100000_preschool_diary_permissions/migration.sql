-- Phase 4B.2: the daily diary's permissions for schools that already exist.
-- New schools get them from rolePermissions (auth/permissions.ts). As agreed
-- with the school owner: Teacher and School Admin read and write diaries;
-- Parent reads their children's sent diaries (and marks them read and
-- replies). Custom roles get nothing new: a school grants it deliberately.
INSERT INTO "Permission" ("code", "description", "updatedAt")
  VALUES
    ('diary.read', 'View daily diaries', CURRENT_TIMESTAMP),
    ('diary.write', 'Write and send daily diaries', CURRENT_TIMESTAMP)
  ON CONFLICT ("code") DO NOTHING;
INSERT INTO "RolePermission" ("schoolId", "roleId", "permissionId", "updatedAt")
  SELECT r."schoolId", r."id", p."id", CURRENT_TIMESTAMP
  FROM "Role" r CROSS JOIN "Permission" p
  WHERE (r."code" IN ('teacher', 'school-admin') AND p."code" IN ('diary.read', 'diary.write'))
     OR (r."code" = 'parent' AND p."code" = 'diary.read')
  ON CONFLICT ("schoolId", "roleId", "permissionId") DO NOTHING;
