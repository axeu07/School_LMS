-- Phase 3d+: course content, question bank, online tests and attempts,
-- exams and marks (learning-model.ts, results-model.ts) as school-scoped
-- tables. One attempt per test and student, one mark per exam, student
-- and subject. Additive only: new tables, checks and audit triggers.
-- CreateTable
CREATE TABLE "Chapter" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "order" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Chapter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Topic" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Topic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Material" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "topicId" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" VARCHAR(20000) NOT NULL,
    "url" VARCHAR(2000) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Question" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "topicId" UUID NOT NULL,
    "text" VARCHAR(2000) NOT NULL,
    "options" JSONB NOT NULL,
    "answer" INTEGER NOT NULL,
    "difficulty" VARCHAR(8) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Question_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineTest" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "teacherAssignmentId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "questionIds" JSONB NOT NULL,
    "duration" INTEGER NOT NULL,
    "opens" VARCHAR(16) NOT NULL,
    "closes" VARCHAR(16) NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "OnlineTest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestAttempt" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "testId" UUID NOT NULL,
    "studentMembershipId" UUID NOT NULL,
    "answers" JSONB NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "submittedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TestAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Exam" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "academicYearId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "date" DATE NOT NULL,
    "maximum" INTEGER NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Exam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExamMark" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "schoolId" UUID NOT NULL,
    "examId" UUID NOT NULL,
    "studentMembershipId" UUID NOT NULL,
    "subjectId" UUID NOT NULL,
    "marks" DOUBLE PRECISION,
    "enteredByMembershipId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ExamMark_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Chapter_schoolId_subjectId_idx" ON "Chapter"("schoolId", "subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "Chapter_schoolId_id_key" ON "Chapter"("schoolId", "id");

-- CreateIndex
CREATE INDEX "Topic_schoolId_chapterId_idx" ON "Topic"("schoolId", "chapterId");

-- CreateIndex
CREATE UNIQUE INDEX "Topic_schoolId_id_key" ON "Topic"("schoolId", "id");

-- CreateIndex
CREATE INDEX "Material_schoolId_topicId_idx" ON "Material"("schoolId", "topicId");

-- CreateIndex
CREATE INDEX "Question_schoolId_subjectId_idx" ON "Question"("schoolId", "subjectId");

-- CreateIndex
CREATE INDEX "Question_schoolId_topicId_idx" ON "Question"("schoolId", "topicId");

-- CreateIndex
CREATE UNIQUE INDEX "Question_schoolId_id_key" ON "Question"("schoolId", "id");

-- CreateIndex
CREATE INDEX "OnlineTest_schoolId_teacherAssignmentId_idx" ON "OnlineTest"("schoolId", "teacherAssignmentId");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineTest_schoolId_id_key" ON "OnlineTest"("schoolId", "id");

-- CreateIndex
CREATE INDEX "TestAttempt_schoolId_studentMembershipId_idx" ON "TestAttempt"("schoolId", "studentMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "TestAttempt_schoolId_testId_studentMembershipId_key" ON "TestAttempt"("schoolId", "testId", "studentMembershipId");

-- CreateIndex
CREATE INDEX "Exam_schoolId_academicYearId_idx" ON "Exam"("schoolId", "academicYearId");

-- CreateIndex
CREATE UNIQUE INDEX "Exam_schoolId_id_key" ON "Exam"("schoolId", "id");

-- CreateIndex
CREATE INDEX "ExamMark_schoolId_studentMembershipId_idx" ON "ExamMark"("schoolId", "studentMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "ExamMark_schoolId_examId_studentMembershipId_subjectId_key" ON "ExamMark"("schoolId", "examId", "studentMembershipId", "subjectId");

-- AddForeignKey
ALTER TABLE "Chapter" ADD CONSTRAINT "Chapter_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Chapter" ADD CONSTRAINT "Chapter_schoolId_subjectId_fkey" FOREIGN KEY ("schoolId", "subjectId") REFERENCES "Subject"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Topic" ADD CONSTRAINT "Topic_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Topic" ADD CONSTRAINT "Topic_schoolId_chapterId_fkey" FOREIGN KEY ("schoolId", "chapterId") REFERENCES "Chapter"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Material" ADD CONSTRAINT "Material_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Material" ADD CONSTRAINT "Material_schoolId_topicId_fkey" FOREIGN KEY ("schoolId", "topicId") REFERENCES "Topic"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_schoolId_subjectId_fkey" FOREIGN KEY ("schoolId", "subjectId") REFERENCES "Subject"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_schoolId_topicId_fkey" FOREIGN KEY ("schoolId", "topicId") REFERENCES "Topic"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OnlineTest" ADD CONSTRAINT "OnlineTest_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OnlineTest" ADD CONSTRAINT "OnlineTest_schoolId_teacherAssignmentId_fkey" FOREIGN KEY ("schoolId", "teacherAssignmentId") REFERENCES "TeacherAssignment"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TestAttempt" ADD CONSTRAINT "TestAttempt_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TestAttempt" ADD CONSTRAINT "TestAttempt_schoolId_testId_fkey" FOREIGN KEY ("schoolId", "testId") REFERENCES "OnlineTest"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "TestAttempt" ADD CONSTRAINT "TestAttempt_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Exam" ADD CONSTRAINT "Exam_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Exam" ADD CONSTRAINT "Exam_schoolId_academicYearId_fkey" FOREIGN KEY ("schoolId", "academicYearId") REFERENCES "AcademicYear"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExamMark" ADD CONSTRAINT "ExamMark_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExamMark" ADD CONSTRAINT "ExamMark_schoolId_examId_fkey" FOREIGN KEY ("schoolId", "examId") REFERENCES "Exam"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExamMark" ADD CONSTRAINT "ExamMark_schoolId_subjectId_fkey" FOREIGN KEY ("schoolId", "subjectId") REFERENCES "Subject"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExamMark" ADD CONSTRAINT "ExamMark_schoolId_studentMembershipId_fkey" FOREIGN KEY ("schoolId", "studentMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ExamMark" ADD CONSTRAINT "ExamMark_schoolId_enteredByMembershipId_fkey" FOREIGN KEY ("schoolId", "enteredByMembershipId") REFERENCES "SchoolMembership"("schoolId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Checks: the LMS rules the database can see on its own.
ALTER TABLE "Chapter" ADD CONSTRAINT "Chapter_check"
  CHECK ("order" > 0 AND length(btrim("title")) > 0);
ALTER TABLE "Topic" ADD CONSTRAINT "Topic_check" CHECK (length(btrim("title")) > 0);
ALTER TABLE "Material" ADD CONSTRAINT "Material_kind_check"
  CHECK ("kind" IN ('Notes', 'PDF', 'Video link'));
ALTER TABLE "Question" ADD CONSTRAINT "Question_check"
  CHECK ("difficulty" IN ('Easy', 'Medium', 'Hard')
    AND jsonb_typeof("options") = 'array'
    AND jsonb_array_length("options") BETWEEN 2 AND 6
    AND "answer" >= 0 AND "answer" < jsonb_array_length("options"));
ALTER TABLE "OnlineTest" ADD CONSTRAINT "OnlineTest_check"
  CHECK ("duration" BETWEEN 5 AND 180
    AND "opens" < "closes"
    AND jsonb_typeof("questionIds") = 'array'
    AND jsonb_array_length("questionIds") > 0);
ALTER TABLE "TestAttempt" ADD CONSTRAINT "TestAttempt_check"
  CHECK (jsonb_typeof("answers") = 'object'
    AND ("submittedAt" IS NULL OR "submittedAt" >= "startedAt"));
ALTER TABLE "Exam" ADD CONSTRAINT "Exam_maximum_check"
  CHECK ("maximum" BETWEEN 1 AND 1000 AND length(btrim("name")) > 0);
ALTER TABLE "ExamMark" ADD CONSTRAINT "ExamMark_marks_check"
  CHECK ("marks" IS NULL OR "marks" >= 0);

-- Audit: tests, attempts, exams and marks (who changed what, and when).
CREATE TRIGGER audit_question AFTER INSERT OR UPDATE OR DELETE ON "Question"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_onlinetest AFTER INSERT OR UPDATE OR DELETE ON "OnlineTest"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_testattempt AFTER INSERT OR UPDATE OR DELETE ON "TestAttempt"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_exam AFTER INSERT OR UPDATE OR DELETE ON "Exam"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
CREATE TRIGGER audit_exammark AFTER INSERT OR UPDATE OR DELETE ON "ExamMark"
  FOR EACH ROW EXECUTE FUNCTION acadmaxis_audit_row();
