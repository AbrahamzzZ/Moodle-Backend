import { callMoodle } from '../../moodle/client.js';
import { hasUserParticipated } from '../forum/forum.service.js';
import { getUserSubmissionStatuses } from '../tasks/tasks.service.js';

const ACTIVITY_TYPES = ['assign', 'forum'];

/** Tareas y foros visibles de un curso (desde su contenido). */
export async function getCourseActivities(courseId, token) {
  const sections = await callMoodle(token, 'core_course_get_contents', { courseid: courseId });

  return sections.flatMap(section =>
    section.modules
      .filter(m => m.visible !== 0 && ACTIVITY_TYPES.includes(m.modname))
      .map(m => ({
        id: m.id, 
        courseId,
        activityId: m.instance,
        name: m.name,
        type: m.modname,
        sectionId: section.id,
        sectionName: section.name,
        description: m.description || null,
        url: m.url || null,
        dates: m.dates || [],
        completiondata: m.completiondata || null,
      }))
  );
}

export async function getAssignments(courseIds, token) {
  const { courses = [] } = await callMoodle(token, 'mod_assign_get_assignments', { courseids: courseIds });

  return courses.flatMap(course =>
    (course.assignments ?? []).map(a => ({
      id: a.id,
      courseId: course.id,
      activityId: a.id,
      name: a.name,
      type: 'assign',
      intro: a.intro,
      duedate: a.duedate,
      cutoffdate: a.cutoffdate,
      allowsubmissionsfromdate: a.allowsubmissionsfromdate,
      timemodified: a.timemodified,
      grade: a.grade,
      submissiondrafts: a.submissiondrafts,
      requiresubmissionstatement: a.requiresubmissionstatement,
    }))
  );
}

export async function getForums(courseIds, token) {
  const forums = await callMoodle(token, 'mod_forum_get_forums_by_courses', { courseids: courseIds });

  return (forums ?? []).map(f => ({
    id: f.id,
    courseId: f.course,
    activityId: f.id,
    name: f.name,
    type: 'forum',
    intro: f.intro,
    timemodified: f.timemodified,
    duedate: f.duedate || null,
  }));
}

/**
 * Estado de una actividad para el estudiante:
 *  - "entregada": tarea enviada para calificar, o foro en el que ya participó.
 *  - "vencida":   pasó la fecha de entrega sin entregar.
 *  - "pendiente": aún no la entrega y está a tiempo (o no tiene fecha).
 *  - null:        foro sin fecha de entrega (no hay nada que entregar).
 */
function computeStatus({ done, duedate, required }, now) {
  if (done) return 'entregada';
  if (!required) return null;
  if (duedate && duedate < now) return 'vencida';
  return 'pendiente';
}

/** Agrega `status` a cada actividad consultando a Moodle si el usuario ya entregó. */
async function addStatuses(activities, userId, token) {
  const now = Math.floor(Date.now() / 1000);

  const assignIds = activities.filter(a => a.type === 'assign').map(a => a.activityId);
  let submissions = new Map();
  try {
    submissions = await getUserSubmissionStatuses(userId, assignIds);
  } catch (error) {
    // Sin esta información el estado se calcula solo por fecha (p. ej. si falta la función en Moodle).
    console.error('[actividades] No se pudo consultar el estado de las entregas:', error.message);
  }

  // Solo los foros con fecha de entrega tienen estado; revisar la participación cuesta varias llamadas.
  const forumParticipation = new Map(
    await Promise.all(
      activities
        .filter(a => a.type === 'forum' && a.duedate)
        .map(async a => [a.activityId, await hasUserParticipated(userId, a.activityId, token).catch(() => false)])
    )
  );

  return activities.map(activity => {
    const isAssign = activity.type === 'assign';
    const done = isAssign
      ? submissions.get(activity.activityId) === 'submitted'
      : forumParticipation.get(activity.activityId) === true;

    return {
      ...activity,
      status: computeStatus({ done, duedate: activity.duedate, required: isAssign || Boolean(activity.duedate) }, now),
    };
  });
}

/**
 * Actividades de varios cursos, completadas con fechas, descripción y el estado de entrega
 * del usuario (ver computeStatus).
 */
export async function getActivitiesForCourses(courseIds, token, userId) {
  const activities = await getActivitiesDetail(courseIds, token);
  return addStatuses(activities, userId, token);
}

async function getActivitiesDetail(courseIds, token) {
  const [perCourse, assignments, forums] = await Promise.all([
    Promise.all(courseIds.map(id => getCourseActivities(id, token))),
    getAssignments(courseIds, token),
    getForums(courseIds, token),
  ]);

  const assignmentsById = new Map(assignments.map(a => [a.id, a]));
  const forumsById = new Map(forums.map(f => [f.id, f]));

  return perCourse.flat().map(activity => {
    if (activity.type === 'assign') {
      const detail = assignmentsById.get(activity.activityId);
      return detail
        ? {
            ...activity,
            duedate: detail.duedate,
            cutoffdate: detail.cutoffdate,
            allowsubmissionsfromdate: detail.allowsubmissionsfromdate,
            grade: detail.grade,
            intro: detail.intro,
          }
        : activity;
    }

    const detail = forumsById.get(activity.activityId);
    return detail
      ? { ...activity, intro: detail.intro, timemodified: detail.timemodified, duedate: detail.duedate }
      : activity;
  });
}
