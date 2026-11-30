import { env } from '../config/env.js';
import prisma from '../lib/prisma.js';
import { ADMIN_TOKEN } from '../moodle/tokens.js';
import { getForums, hasUserParticipated } from '../modules/forum/forum.service.js';
import { getUserCourses } from '../modules/courses/courses.service.js';
import { getUserRoleInCourse } from '../modules/auth/auth.service.js';
import { sendPushToUser } from '../modules/notifications/notifications.service.js';
import { cached, createUserJob, formatTimeLeft } from './userJob.js';

/**
 * Recordatorio de foros por cerrar en los que el estudiante aún no participó.
 * Corre sin un usuario conectado: usa el token admin para consultar Moodle.
 */
const REMINDER_WINDOW_SECONDS = env.forumReminder.windowMinutes * 60;

function getForumDeadline(forum) {
  return forum.duedate || forum.cutoffdate || 0;
}

async function processUser(userId, { now, cache }) {
  const courses = await getUserCourses(userId, ADMIN_TOKEN);

  for (const course of courses) {
    const forums = await cached(cache, `forums:${course.id}`, () => getForums([course.id], ADMIN_TOKEN));

    const expiringForums = forums.filter(forum => {
      const deadline = getForumDeadline(forum);
      return deadline > now && deadline - now <= REMINDER_WINDOW_SECONDS;
    });

    if (!expiringForums.length) continue;

    // Solo se recuerda a estudiantes, no a docentes.
    const role = await getUserRoleInCourse(userId, course.id);
    if (role !== 'estudiante') continue;

    for (const forum of expiringForums) {
      const alreadySent = await prisma.forumReminder.findUnique({
        where: { userId_forumId: { userId, forumId: forum.id } },
      });
      if (alreadySent) continue;

      if (await hasUserParticipated(userId, forum.id, ADMIN_TOKEN)) continue;

      const timeLeft = formatTimeLeft(getForumDeadline(forum) - now);
      const delivered = await sendPushToUser(userId, {
        title: 'Foro por cerrar',
        body: `El foro "${forum.name}" (${course.fullname}) cierra en ${timeLeft} y aún no has participado.`,
        data: { type: 'forum-reminder', courseId: course.id, forumId: forum.id },
      });

      if (!delivered) continue;

      await prisma.forumReminder.create({
        data: { userId, courseId: course.id, forumId: forum.id },
      });
      console.log(`[recordatorios] Enviado a usuario ${userId}, foro ${forum.id}`);
    }
  }
}

export const runForumReminderJob = createUserJob('recordatorios', processUser);
