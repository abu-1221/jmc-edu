-- Recovered read-only from JMC EDU Neon public schema on 30 Sep 2026.
-- For a NEW EMPTY database only. Never apply this to the live database.
-- No user records, credentials, DROP, or TRUNCATE statements.

CREATE TABLE "announcements" (
  "id" SERIAL NOT NULL,
  "title" text NOT NULL,
  "body" text DEFAULT ''::text,
  "scope" text NOT NULL DEFAULT 'all'::text,
  "department_id" integer,
  "created_by" integer,
  "created_at" timestamp with time zone DEFAULT now()
);

CREATE TABLE "app_settings" (
  "key" text NOT NULL,
  "value" text NOT NULL
);

CREATE TABLE "assignment_submissions" (
  "id" SERIAL NOT NULL,
  "assignment_id" integer,
  "student_id" integer,
  "answer" text DEFAULT ''::text,
  "filename" text,
  "mime" text,
  "bytes" bytea,
  "grade" numeric,
  "feedback" text,
  "submitted_at" timestamp with time zone DEFAULT now(),
  "graded_at" timestamp with time zone
);

CREATE TABLE "assignments" (
  "id" SERIAL NOT NULL,
  "subject_id" integer,
  "title" text NOT NULL,
  "details" text DEFAULT ''::text,
  "due_date" date,
  "created_by" integer,
  "created_at" timestamp with time zone DEFAULT now()
);

CREATE TABLE "attendance" (
  "id" SERIAL NOT NULL,
  "student_id" integer,
  "subject_id" integer,
  "date" date NOT NULL,
  "hour" integer NOT NULL,
  "status" varchar(10) NOT NULL,
  "marked_by" integer,
  "marked_at" timestamp with time zone DEFAULT now(),
  "reason" text
);

CREATE TABLE "calendar_items" (
  "id" SERIAL NOT NULL,
  "class_id" integer,
  "date" date NOT NULL,
  "title" text NOT NULL,
  "details" text NOT NULL DEFAULT ''::text
);

CREATE TABLE "classes" (
  "id" SERIAL NOT NULL,
  "name" varchar(80) NOT NULL,
  "semester" integer NOT NULL DEFAULT 5,
  "department_id" integer
);

CREATE TABLE "college_attachments" (
  "id" SERIAL NOT NULL,
  "kind" text NOT NULL,
  "class_id" integer,
  "subject_id" integer,
  "title" text NOT NULL DEFAULT ''::text,
  "filename" text NOT NULL,
  "mime" text NOT NULL,
  "bytes" bytea NOT NULL,
  "uploaded_by" integer,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE "date_day_orders" (
  "class_id" integer NOT NULL,
  "date" date NOT NULL,
  "day_order" integer NOT NULL
);

CREATE TABLE "departments" (
  "id" SERIAL NOT NULL,
  "name" text NOT NULL
);

CREATE TABLE "exam_fees" (
  "id" SERIAL NOT NULL,
  "student_id" integer,
  "title" text NOT NULL,
  "amount_paise" integer NOT NULL,
  "due_date" date,
  "status" text NOT NULL DEFAULT 'due'::text,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);

CREATE TABLE "exams" (
  "id" SERIAL NOT NULL,
  "class_id" integer,
  "subject_id" integer,
  "title" varchar(120) NOT NULL,
  "exam_date" date NOT NULL,
  "start_time" time without time zone NOT NULL,
  "duration_minutes" integer NOT NULL,
  "max_marks" integer NOT NULL DEFAULT 100,
  "min_marks" integer NOT NULL DEFAULT 35
);

CREATE TABLE "library_books" (
  "id" SERIAL NOT NULL,
  "title" text NOT NULL,
  "author" text NOT NULL DEFAULT ''::text,
  "copies" integer NOT NULL DEFAULT 1
);

CREATE TABLE "library_loans" (
  "id" SERIAL NOT NULL,
  "book_id" integer,
  "student_id" integer,
  "borrowed_at" date NOT NULL DEFAULT CURRENT_DATE,
  "due_at" date,
  "returned_at" date
);

CREATE TABLE "marks" (
  "id" SERIAL NOT NULL,
  "student_id" integer,
  "subject_id" integer,
  "assessment" varchar(40) NOT NULL,
  "marks_obtained" numeric NOT NULL,
  "max_marks" integer NOT NULL DEFAULT 50
);

CREATE TABLE "parent_links" (
  "user_id" integer NOT NULL,
  "student_id" integer NOT NULL
);

CREATE TABLE "qr_tokens" (
  "code" text NOT NULL,
  "class_id" integer,
  "subject_id" integer,
  "date" text,
  "hour" integer,
  "expires_at" timestamp with time zone
);

CREATE TABLE "question_bank" (
  "id" SERIAL NOT NULL,
  "subject_id" integer,
  "q" text NOT NULL,
  "o1" text,
  "o2" text,
  "o3" text,
  "o4" text,
  "correct" integer,
  "created_by" integer
);

CREATE TABLE "quiz_attempts" (
  "id" SERIAL NOT NULL,
  "quiz_id" integer,
  "student_id" integer,
  "score" integer,
  "total" integer,
  "created_at" timestamp with time zone DEFAULT now()
);

CREATE TABLE "quiz_questions" (
  "id" SERIAL NOT NULL,
  "quiz_id" integer,
  "q" text NOT NULL,
  "o1" text,
  "o2" text,
  "o3" text,
  "o4" text,
  "correct" integer
);

CREATE TABLE "quizzes" (
  "id" SERIAL NOT NULL,
  "subject_id" integer,
  "title" text NOT NULL,
  "created_by" integer,
  "created_at" timestamp with time zone DEFAULT now()
);

CREATE TABLE "semester_results" (
  "student_id" integer NOT NULL,
  "subject_id" integer NOT NULL,
  "external_marks" numeric,
  "published" boolean NOT NULL DEFAULT false
);

CREATE TABLE "staff_profiles" (
  "user_id" integer NOT NULL,
  "title" text NOT NULL DEFAULT 'Staff'::text,
  "photo_url" text NOT NULL DEFAULT ''::text,
  "department_id" integer
);

CREATE TABLE "students" (
  "id" SERIAL NOT NULL,
  "user_id" integer,
  "class_id" integer,
  "reg_no" varchar(20) NOT NULL,
  "roll_no" text,
  "name" varchar(120) NOT NULL,
  "photo_mime" text,
  "photo" bytea
);

CREATE TABLE "subject_details" (
  "subject_id" integer NOT NULL,
  "staff_user_id" integer,
  "syllabus" text NOT NULL DEFAULT ''::text
);

CREATE TABLE "subjects" (
  "id" SERIAL NOT NULL,
  "class_id" integer,
  "name" varchar(120) NOT NULL,
  "code" varchar(20) NOT NULL,
  "is_elective" boolean DEFAULT false,
  "credits" integer DEFAULT 3
);

CREATE TABLE "timetable" (
  "id" SERIAL NOT NULL,
  "class_id" integer,
  "weekday" integer NOT NULL,
  "hour" integer NOT NULL,
  "subject_id" integer
);

CREATE TABLE "users" (
  "id" SERIAL NOT NULL,
  "mobile" varchar(15) NOT NULL,
  "password_hash" text NOT NULL,
  "role" varchar(10) NOT NULL,
  "name" varchar(120) NOT NULL
);

ALTER TABLE "announcements" ADD CONSTRAINT "announcements_department_id_fkey" FOREIGN KEY (department_id) REFERENCES departments(id);
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_pkey" PRIMARY KEY (id);
ALTER TABLE "app_settings" ADD CONSTRAINT "app_settings_pkey" PRIMARY KEY (key);
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_assignment_id_fkey" FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE;
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_assignment_id_student_id_key" UNIQUE (assignment_id, student_id);
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_pkey" PRIMARY KEY (id);
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_student_id_fkey" FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_pkey" PRIMARY KEY (id);
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_subject_id_fkey" FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE;
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_marked_by_fkey" FOREIGN KEY (marked_by) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_pkey" PRIMARY KEY (id);
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_status_check" CHECK (((status)::text = ANY ((ARRAY['present'::character varying, 'absent'::character varying, 'od'::character varying, 'leave'::character varying, 'holiday'::character varying])::text[])));
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_student_id_date_hour_key" UNIQUE (student_id, date, hour);
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_student_id_fkey" FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_subject_id_fkey" FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE;
ALTER TABLE "calendar_items" ADD CONSTRAINT "calendar_items_class_id_fkey" FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE;
ALTER TABLE "calendar_items" ADD CONSTRAINT "calendar_items_pkey" PRIMARY KEY (id);
ALTER TABLE "classes" ADD CONSTRAINT "classes_department_id_fkey" FOREIGN KEY (department_id) REFERENCES departments(id);
ALTER TABLE "classes" ADD CONSTRAINT "classes_pkey" PRIMARY KEY (id);
ALTER TABLE "college_attachments" ADD CONSTRAINT "college_attachments_check" CHECK ((((kind = 'calendar'::text) AND (class_id IS NOT NULL) AND (subject_id IS NULL)) OR (((kind = 'syllabus'::text) OR (kind = 'material'::text)) AND (subject_id IS NOT NULL) AND (class_id IS NULL))));
ALTER TABLE "college_attachments" ADD CONSTRAINT "college_attachments_class_id_fkey" FOREIGN KEY (class_id) REFERENCES classes(id);
ALTER TABLE "college_attachments" ADD CONSTRAINT "college_attachments_pkey" PRIMARY KEY (id);
ALTER TABLE "college_attachments" ADD CONSTRAINT "college_attachments_subject_id_fkey" FOREIGN KEY (subject_id) REFERENCES subjects(id);
ALTER TABLE "college_attachments" ADD CONSTRAINT "college_attachments_uploaded_by_fkey" FOREIGN KEY (uploaded_by) REFERENCES users(id);
ALTER TABLE "date_day_orders" ADD CONSTRAINT "date_day_orders_class_id_fkey" FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE;
ALTER TABLE "date_day_orders" ADD CONSTRAINT "date_day_orders_day_order_check" CHECK (((day_order >= 1) AND (day_order <= 7)));
ALTER TABLE "date_day_orders" ADD CONSTRAINT "date_day_orders_pkey" PRIMARY KEY (class_id, date);
ALTER TABLE "departments" ADD CONSTRAINT "departments_name_key" UNIQUE (name);
ALTER TABLE "departments" ADD CONSTRAINT "departments_pkey" PRIMARY KEY (id);
ALTER TABLE "exam_fees" ADD CONSTRAINT "exam_fees_amount_paise_check" CHECK ((amount_paise >= 0));
ALTER TABLE "exam_fees" ADD CONSTRAINT "exam_fees_pkey" PRIMARY KEY (id);
ALTER TABLE "exam_fees" ADD CONSTRAINT "exam_fees_status_check" CHECK ((status = ANY (ARRAY['paid'::text, 'due'::text, 'unpaid'::text])));
ALTER TABLE "exam_fees" ADD CONSTRAINT "exam_fees_student_id_fkey" FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
ALTER TABLE "exams" ADD CONSTRAINT "exams_class_id_fkey" FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE;
ALTER TABLE "exams" ADD CONSTRAINT "exams_pkey" PRIMARY KEY (id);
ALTER TABLE "exams" ADD CONSTRAINT "exams_subject_id_fkey" FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE;
ALTER TABLE "library_books" ADD CONSTRAINT "library_books_copies_check" CHECK ((copies >= 0));
ALTER TABLE "library_books" ADD CONSTRAINT "library_books_pkey" PRIMARY KEY (id);
ALTER TABLE "library_loans" ADD CONSTRAINT "library_loans_book_id_fkey" FOREIGN KEY (book_id) REFERENCES library_books(id) ON DELETE CASCADE;
ALTER TABLE "library_loans" ADD CONSTRAINT "library_loans_pkey" PRIMARY KEY (id);
ALTER TABLE "library_loans" ADD CONSTRAINT "library_loans_student_id_fkey" FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
ALTER TABLE "marks" ADD CONSTRAINT "marks_pkey" PRIMARY KEY (id);
ALTER TABLE "marks" ADD CONSTRAINT "marks_student_id_fkey" FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
ALTER TABLE "marks" ADD CONSTRAINT "marks_student_id_subject_id_assessment_key" UNIQUE (student_id, subject_id, assessment);
ALTER TABLE "marks" ADD CONSTRAINT "marks_subject_id_fkey" FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE;
ALTER TABLE "parent_links" ADD CONSTRAINT "parent_links_pkey" PRIMARY KEY (user_id, student_id);
ALTER TABLE "parent_links" ADD CONSTRAINT "parent_links_student_id_fkey" FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
ALTER TABLE "parent_links" ADD CONSTRAINT "parent_links_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "qr_tokens" ADD CONSTRAINT "qr_tokens_pkey" PRIMARY KEY (code);
ALTER TABLE "question_bank" ADD CONSTRAINT "question_bank_pkey" PRIMARY KEY (id);
ALTER TABLE "question_bank" ADD CONSTRAINT "question_bank_subject_id_fkey" FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE;
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_pkey" PRIMARY KEY (id);
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_quiz_id_fkey" FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE;
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_student_id_fkey" FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
ALTER TABLE "quiz_questions" ADD CONSTRAINT "quiz_questions_pkey" PRIMARY KEY (id);
ALTER TABLE "quiz_questions" ADD CONSTRAINT "quiz_questions_quiz_id_fkey" FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE;
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_pkey" PRIMARY KEY (id);
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_subject_id_fkey" FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE;
ALTER TABLE "semester_results" ADD CONSTRAINT "semester_results_external_marks_check" CHECK (((external_marks >= (0)::numeric) AND (external_marks <= (75)::numeric)));
ALTER TABLE "semester_results" ADD CONSTRAINT "semester_results_pkey" PRIMARY KEY (student_id, subject_id);
ALTER TABLE "semester_results" ADD CONSTRAINT "semester_results_student_id_fkey" FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE;
ALTER TABLE "semester_results" ADD CONSTRAINT "semester_results_subject_id_fkey" FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE;
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_department_id_fkey" FOREIGN KEY (department_id) REFERENCES departments(id);
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_pkey" PRIMARY KEY (user_id);
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "students" ADD CONSTRAINT "students_class_id_fkey" FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE;
ALTER TABLE "students" ADD CONSTRAINT "students_pkey" PRIMARY KEY (id);
ALTER TABLE "students" ADD CONSTRAINT "students_reg_no_key" UNIQUE (reg_no);
ALTER TABLE "students" ADD CONSTRAINT "students_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE "students" ADD CONSTRAINT "students_user_id_key" UNIQUE (user_id);
ALTER TABLE "subject_details" ADD CONSTRAINT "subject_details_pkey" PRIMARY KEY (subject_id);
ALTER TABLE "subject_details" ADD CONSTRAINT "subject_details_staff_user_id_fkey" FOREIGN KEY (staff_user_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE "subject_details" ADD CONSTRAINT "subject_details_subject_id_fkey" FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE;
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_class_id_fkey" FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE;
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_pkey" PRIMARY KEY (id);
ALTER TABLE "timetable" ADD CONSTRAINT "timetable_class_id_fkey" FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE;
ALTER TABLE "timetable" ADD CONSTRAINT "timetable_class_id_weekday_hour_key" UNIQUE (class_id, weekday, hour);
ALTER TABLE "timetable" ADD CONSTRAINT "timetable_pkey" PRIMARY KEY (id);
ALTER TABLE "timetable" ADD CONSTRAINT "timetable_subject_id_fkey" FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE;
ALTER TABLE "users" ADD CONSTRAINT "users_mobile_key" UNIQUE (mobile);
ALTER TABLE "users" ADD CONSTRAINT "users_pkey" PRIMARY KEY (id);
ALTER TABLE "users" ADD CONSTRAINT "users_role_check" CHECK (((role)::text = ANY ((ARRAY['student'::character varying, 'staff'::character varying, 'incharge'::character varying, 'admin'::character varying, 'superadmin'::character varying, 'parent'::character varying])::text[])));

CREATE INDEX idx_ann_dept ON public.announcements USING btree (department_id);
CREATE INDEX idx_asub_assignment ON public.assignment_submissions USING btree (assignment_id);
CREATE INDEX idx_att_date ON public.attendance USING btree (date, hour);
CREATE INDEX idx_att_student ON public.attendance USING btree (student_id, date);
CREATE INDEX idx_att_student_subject ON public.attendance USING btree (student_id, subject_id);
CREATE INDEX idx_calendar_class_date ON public.calendar_items USING btree (class_id, date);
CREATE INDEX idx_college_attachments_class ON public.college_attachments USING btree (class_id, kind);
CREATE INDEX idx_college_attachments_subject ON public.college_attachments USING btree (subject_id, kind);
CREATE INDEX idx_fees_student ON public.exam_fees USING btree (student_id);
CREATE INDEX idx_loans_student ON public.library_loans USING btree (student_id);
CREATE INDEX idx_marks_student ON public.marks USING btree (student_id);
CREATE INDEX idx_marks_student_subject ON public.marks USING btree (student_id, subject_id);
CREATE INDEX idx_marks_subject ON public.marks USING btree (subject_id);
CREATE INDEX idx_plinks_student ON public.parent_links USING btree (student_id);
CREATE INDEX idx_qatt_quiz ON public.quiz_attempts USING btree (quiz_id);
CREATE INDEX idx_semres_student ON public.semester_results USING btree (student_id);
CREATE INDEX idx_students_class ON public.students USING btree (class_id);
CREATE INDEX idx_tt_class_day_hour ON public.timetable USING btree (class_id, weekday, hour);
