-- Phase 4C: enrollments can be Graduated (set only by Graduate class).
-- Same check as 20261130090000_academics_people_roles otherwise.
ALTER TABLE "Enrollment" DROP CONSTRAINT "Enrollment_status_check";
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_status_check"
  CHECK ("status" IN ('Enrolled', 'Withdrawn', 'Graduated'));
