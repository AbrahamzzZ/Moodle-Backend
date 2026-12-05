import { callMoodle } from '../../moodle/client.js';
import { uploadDraftFile } from '../../moodle/files.js';
import { ADMIN_TOKEN } from '../../moodle/tokens.js';
import { badRequest, forbidden, notFound } from '../../lib/errors.js';

/**
 * Estado de la entrega de un usuario en varias tareas.
 */
export async function getUserSubmissionStatuses(userId, assignmentIds) {
  const statuses = new Map();
  if (!assignmentIds.length) return statuses;

  const { assignments = [] } = await callMoodle(ADMIN_TOKEN, 'mod_assign_get_submissions', {
    assignmentids: assignmentIds,
  });

  for (const assignment of assignments) {
    // Si la tarea permite reintentos hay un registro por intento: vale el más reciente.
    const latest = (assignment.submissions ?? [])
      .filter(submission => submission.userid === userId)
      .sort((a, b) => (b.attemptnumber ?? 0) - (a.attemptnumber ?? 0))[0];

    if (latest) statuses.set(assignment.assignmentid, latest.status);
  }

  return statuses;
}

export async function getCourseAssignmentOverview(courseId, token) {
  const [courseData, enrolledUsers] = await Promise.all([
    callMoodle(token, 'mod_assign_get_assignments', { courseids: [courseId] }),
    callMoodle(token, 'core_enrol_get_enrolled_users', { courseid: courseId }),
  ]);
  const assignments = courseData.courses
    ?.find(course => course.id === courseId)
    ?.assignments ?? [];
  const students = enrolledUsers.filter(user =>
    user.roles?.some(role => role.shortname === 'student')
  );

  if (!assignments.length) return [];

  const [submissionResponse, gradeResponse] = await Promise.all([
    callMoodle(token, 'mod_assign_get_submissions', {
      assignmentids: assignments.map(assignment => assignment.id),
    }),
    callMoodle(token, 'mod_assign_get_grades', {
      assignmentids: assignments.map(assignment => assignment.id),
    }),
  ]);
  const submissionData = submissionResponse.assignments ?? [];
  const submissionsByAssignment = new Map(
    submissionData.map(assignment => [assignment.assignmentid, assignment.submissions ?? []])
  );
  const gradesByAssignment = new Map(
    (gradeResponse.assignments ?? []).map(assignment => [
      assignment.assignmentid,
      new Map((assignment.grades ?? []).map(grade => [grade.userid, grade])),
    ])
  );

  return assignments.map(assignment => {
    const submissions = submissionsByAssignment.get(assignment.id) ?? [];
    const grades = gradesByAssignment.get(assignment.id) ?? new Map();
    const studentSubmissions = students.map(student => {
      const latest = submissions
        .filter(submission => submission.userid === student.id)
        .sort((a, b) => (b.attemptnumber ?? 0) - (a.attemptnumber ?? 0))[0];
      const grade = grades.get(student.id);
      const plugins = latest?.plugins ?? [];
      const onlineText = plugins
        .find(plugin => plugin.type === 'onlinetext')
        ?.editorfields?.[0]?.text ?? '';
      const files = (plugins.find(plugin => plugin.type === 'file')?.fileareas ?? [])
        .flatMap(filearea => filearea.files ?? [])
        .map(file => ({
          filename: file.filename,
          fileurl: file.fileurl,
          filesize: file.filesize,
        }));
      const status = latest?.status ?? 'not_submitted';
      const needsGrading = status === 'submitted' && !grade && latest?.gradingstatus !== 'graded';

      return {
        userId: student.id,
        fullname: student.fullname,
        status,
        needsGrading,
        lastModified: latest?.timemodified || latest?.timecreated || null,
        attemptNumber: latest?.attemptnumber ?? 0,
        onlineText,
        files,
        grade: grade?.grade != null && Number(grade.grade) >= 0 ? Number(grade.grade) : null,
        gradedAt: grade?.timemodified || null,
      };
    });

    return {
      id: assignment.id,
      name: assignment.name,
      courseId: assignment.course,
      gradeMax: Number(assignment.grade) > 0 ? Number(assignment.grade) : null,
      duedate: assignment.duedate || null,
      submittedCount: studentSubmissions.filter(student => student.status === 'submitted').length,
      pendingGradeCount: studentSubmissions.filter(student => student.needsGrading).length,
      students: studentSubmissions,
    };
  });
}

export async function gradeAssignmentSubmission({
  courseId,
  assignmentId,
  userId,
  grade,
  comments,
  token,
}) {
  const [courseData, enrolledUsers, submissionResponse] = await Promise.all([
    callMoodle(token, 'mod_assign_get_assignments', { courseids: [courseId] }),
    callMoodle(token, 'core_enrol_get_enrolled_users', { courseid: courseId }),
    callMoodle(token, 'mod_assign_get_submissions', { assignmentids: [assignmentId] }),
  ]);
  const assignment = courseData.courses
    ?.find(course => course.id === courseId)
    ?.assignments?.find(item => item.id === assignmentId);

  if (!assignment) throw notFound('Tarea no encontrada en este curso');

  const student = enrolledUsers.find(user =>
    user.id === userId && user.roles?.some(role => role.shortname === 'student')
  );
  if (!student) throw forbidden('El estudiante no está matriculado en este curso');

  const gradeMax = Number(assignment.grade);
  if (!Number.isFinite(gradeMax) || gradeMax <= 0) {
    throw badRequest('Esta tarea no usa una escala numérica compatible con la calificación móvil');
  }
  if (!Number.isFinite(grade) || grade < 0 || grade > gradeMax) {
    throw badRequest(`La nota debe estar entre 0 y ${gradeMax}`);
  }

  const currentSubmission = submissionResponse.assignments
    ?.find(item => item.assignmentid === assignmentId)
    ?.submissions
    ?.filter(item => item.userid === userId)
    ?.sort((a, b) => (b.attemptnumber ?? 0) - (a.attemptnumber ?? 0))[0];
  if (!currentSubmission || currentSubmission.status !== 'submitted') {
    throw badRequest('Solo se pueden calificar entregas enviadas');
  }

  await callMoodle(
    token,
    'mod_assign_save_grade',
    {
      assignmentid: assignmentId,
      userid: userId,
      grade,
      attemptnumber: currentSubmission.attemptnumber ?? 0,
      addattempt: 0,
      workflowstate: '',
      applytoall: 0,
      plugindata: comments.trim()
        ? {
            assignfeedbackcomments_editor: {
              text: comments,
              format: 1,
              itemid: 0,
            },
          }
        : {},
    },
    { method: 'POST' }
  );
}

function getSubmissionStatus(taskId, token) {
  return callMoodle(token, 'mod_assign_get_submission_status', { assignid: taskId });
}

function isSubmissionPluginEnabled(configs = [], plugin) {
  return configs.some(
    c => c.subtype === 'assignsubmission' && c.plugin === plugin && c.name === 'enabled' && c.value === '1'
  );
}

/**
 * Detalle de una tarea para el estudiante: enunciado, fechas, tipos de entrega permitidos, su entrega actual y la calificación/retroalimentación si ya fue calificada.
 */
export async function getTaskDetail({ courseId, taskId, token }) {
  const [assignments, status] = await Promise.all([
    callMoodle(token, 'mod_assign_get_assignments', { courseids: [courseId] }),
    getSubmissionStatus(taskId, token),
  ]);

  const assignment = assignments.courses
    ?.flatMap(course => course.assignments ?? [])
    .find(a => a.id === taskId);
  if (!assignment) return null;

  const submission = status.lastattempt?.submission;
  const plugins = submission?.plugins ?? [];
  const onlineText = plugins.find(p => p.type === 'onlinetext')?.editorfields?.[0]?.text ?? '';
  const files = (plugins.find(p => p.type === 'file')?.fileareas?.[0]?.files ?? []).map(f => ({
    filename: f.filename,
    fileurl: f.fileurl,
    filesize: f.filesize,
    mimetype: f.mimetype,
  }));

  const feedback = status.feedback;
  const feedbackComments = feedback?.plugins?.find(p => p.type === 'comments')?.editorfields?.[0]?.text;

  return {
    id: assignment.id,
    cmid: assignment.cmid,
    courseId: assignment.course,
    name: assignment.name,
    gradeMax: Number(assignment.grade) > 0 ? Number(assignment.grade) : null,
    intro: assignment.intro ?? '',
    duedate: assignment.duedate || null,
    cutoffdate: assignment.cutoffdate || null,
    allowSubmissionsFrom: assignment.allowsubmissionsfromdate || null,
    submissionTypes: {
      onlineText: isSubmissionPluginEnabled(assignment.configs, 'onlinetext'),
      file: isSubmissionPluginEnabled(assignment.configs, 'file'),
    },
    submission: {
      status: submission?.status ?? 'new', // new | draft | submitted
      gradingStatus: status.lastattempt?.gradingstatus ?? null, // graded | notgraded
      canEdit: status.lastattempt?.canedit ?? false,
      canSubmit: status.lastattempt?.cansubmit ?? false,
      lastModified: submission?.timemodified ?? null,
      onlineText,
      files,
    },
    feedback: feedback
      ? {
          grade: feedback.gradefordisplay?.replace(/&nbsp;/g, ' ') ?? null,
          gradedAt: feedback.gradeddate ?? null,
          comments: feedbackComments || null,
        }
      : null,
  };
}

export async function submitText({ taskId, text, token }) {
  return callMoodle(
    token,
    'mod_assign_save_submission',
    {
      assignmentid: taskId,
      plugindata: { onlinetext_editor: { text: `<p>${text}</p>`, format: 1, itemid: 0 } },
    },
    { method: 'POST' }
  );
}

/** Sube el archivo al borrador del estudiante, lo adjunta a la entrega y la envía a calificar. */
export async function submitFile({ taskId, filePath, fileName, token }) {
  const draftItemId = await uploadDraftFile({ filePath, fileName, token });
  const plugindata = { files_filemanager: draftItemId };
  const status = await getSubmissionStatus(taskId, token);
  const onlinetext = status.lastattempt?.submission?.plugins
    ?.find(p => p.type === 'onlinetext')
    ?.editorfields?.[0];
  if (onlinetext) {
    plugindata.onlinetext_editor = { text: onlinetext.text ?? '', format: onlinetext.format ?? 1, itemid: 0 };
  }

  await callMoodle(token, 'mod_assign_save_submission', { assignmentid: taskId, plugindata }, { method: 'POST' });
  await callMoodle(
    token,
    'mod_assign_submit_for_grading',
    { assignmentid: taskId, acceptsubmissionstatement: 1 },
    { method: 'POST' }
  );
}
