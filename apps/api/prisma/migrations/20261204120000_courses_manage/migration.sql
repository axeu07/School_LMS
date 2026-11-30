-- Phase 3d+: writing course content (chapters, topics, materials) gets its
-- own permission, courses.manage, instead of assessments.manage. The
-- built-in Teacher and School Admin roles keep what they could do; custom
-- roles get nothing new (a school grants it to them deliberately).
INSERT INTO "Permission" ("code", "description", "updatedAt")
  VALUES ('courses.manage', 'Create and edit course content', CURRENT_TIMESTAMP)
  ON CONFLICT ("code") DO NOTHING;
INSERT INTO "RolePermission" ("schoolId", "roleId", "permissionId", "updatedAt")
  SELECT r."schoolId", r."id", p."id", CURRENT_TIMESTAMP
  FROM "Role" r CROSS JOIN "Permission" p
  WHERE r."code" IN ('teacher', 'school-admin') AND p."code" = 'courses.manage'
  ON CONFLICT ("schoolId", "roleId", "permissionId") DO NOTHING;
