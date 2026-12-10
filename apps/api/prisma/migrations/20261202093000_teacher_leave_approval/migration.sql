-- Class teachers review their students' leave in the LMS: the built-in
-- Teacher role holds leave.approve (the rules limit it to their classes).
INSERT INTO "RolePermission" ("schoolId", "roleId", "permissionId", "updatedAt")
SELECT r."schoolId", r."id", p."id", CURRENT_TIMESTAMP
  FROM "Role" r, "Permission" p
 WHERE r."code" = 'teacher' AND p."code" = 'leave.approve'
ON CONFLICT ("schoolId", "roleId", "permissionId") DO NOTHING;
