import fs from 'fs/promises';
import { badRequest, forbidden, notFound } from '../../lib/errors.js';
import { requireFields, toId } from '../../lib/validate.js';
import { withUserToken } from '../../moodle/tokens.js';
import { getUserRoleInCourse } from '../auth/auth.service.js';
import {
  getCourseAssignmentOverview,
  getTaskDetail,
  gradeAssignmentSubmission,
  submitFile,
  submitText,
} from './tasks.service.js';

/** GET /api/teacher/courses/:courseId/assignments */
export async function getTeacherCourseAssignments(req, res) {
  const courseId = toId(req.params.courseId, 'courseId');
  const role = await getUserRoleInCourse(req.user.id, courseId);
  if (role !== 'docente') throw forbidden('Solo los docentes del curso pueden consultar las entregas');

  const assignments = await withUserToken(req.user.id, token =>
    getCourseAssignmentOverview(courseId, token)
  );
  res.json({ ok: true, assignments });
}

/** POST /api/teacher/courses/:courseId/assignments/:assignmentId/submissions/:userId/grade */
export async function postTeacherAssignmentGrade(req, res) {
  const courseId = toId(req.params.courseId, 'courseId');
  const assignmentId = toId(req.params.assignmentId, 'assignmentId');
  const userId = toId(req.params.userId, 'userId');
  if (req.body.grade == null || String(req.body.grade).trim() === '') {
    throw badRequest('La nota es requerida');
  }
  const grade = Number(req.body.grade);
  if (!Number.isFinite(grade)) throw badRequest('La nota debe ser un número');

  const role = await getUserRoleInCourse(req.user.id, courseId);
  if (role !== 'docente') throw forbidden('Solo los docentes del curso pueden calificar entregas');

  await withUserToken(req.user.id, token =>
    gradeAssignmentSubmission({
      courseId,
      assignmentId,
      userId,
      grade,
      comments: String(req.body.comments ?? ''),
      token,
    })
  );

  res.json({ ok: true, message: 'Calificación guardada correctamente' });
}

/** GET /api/tasks/:taskId?courseId=... */
export async function getTask(req, res) {
  if (!req.params.taskId || !req.query.courseId) throw badRequest('taskId y courseId son requeridos');
  const taskId = toId(req.params.taskId, 'taskId');
  const courseId = toId(req.query.courseId, 'courseId');

  const task = await withUserToken(req.user.id, token => getTaskDetail({ courseId, taskId, token }));
  if (!task) throw notFound('Tarea no encontrada');

  res.json({ ok: true, task });
}

/** POST /api/tasks/submit-text  { taskId, text } */
export async function postTaskText(req, res) {
  requireFields(req.body, ['taskId', 'text']);
  const taskId = toId(req.body.taskId, 'taskId');

  const submission = await withUserToken(req.user.id, token =>
    submitText({ taskId, text: String(req.body.text), token })
  );

  res.json({ ok: true, user: req.user, submission });
}

/** POST /api/tasks/submit-file  (multipart: taskId, file) */
export async function postTaskFile(req, res) {
  const file = req.file;
  try {
    if (!req.body.taskId || !file) throw badRequest('taskId y archivo son requeridos');
    const taskId = toId(req.body.taskId, 'taskId');

    await withUserToken(req.user.id, token =>
      submitFile({ taskId, filePath: file.path, fileName: file.originalname, token })
    );

    res.json({ ok: true, user: req.user, message: 'Archivo enviado correctamente para calificación' });
  } finally {
    // Borra el archivo temporal que dejó multer, haya salido bien o no.
    if (file?.path) await fs.unlink(file.path).catch(() => {});
  }
}
