import { ADMIN_TOKEN } from '../moodle/tokens.js';
import { getUserCourses } from '../modules/courses/courses.service.js';
import { getCourseGradeDetail } from '../modules/grades/grades.service.js';
import {
  getSentNotification,
  saveSentNotification,
  sendPushToUser,
} from '../modules/notifications/notifications.service.js';
import { createUserJob } from './userJob.js';

/**
 * Avisa al estudiante cuando el docente publica o cambia una calificación.
 */
const TYPE = 'grade';
const SEED_TYPE = 'grade-seed';

async function processUser(userId) {
  const seeded = Boolean(await getSentNotification(userId, SEED_TYPE, 0));
  const courses = await getUserCourses(userId, ADMIN_TOKEN);

  for (const course of courses) {
    const detail = await getCourseGradeDetail(userId, course.id, ADMIN_TOKEN);
    const gradedItems = (detail?.items ?? []).filter(item => item.rawGrade != null);

    for (const item of gradedItems) {
      const stamp = item.gradedAt || 0;
      const previous = await getSentNotification(userId, TYPE, item.id);
      if (previous && previous.stamp === stamp) continue;

      if (seeded) {
        const delivered = await sendPushToUser(userId, {
          title: previous ? 'Calificación actualizada' : 'Nueva calificación',
          body: `${item.name} (${course.fullname}): ${item.grade ?? item.rawGrade}`,
          data: { type: TYPE, courseId: course.id },
        });
        if (!delivered) continue;
        console.log(`[calificaciones] Aviso enviado a usuario ${userId}, ítem ${item.id}`);
      }

      await saveSentNotification(userId, TYPE, item.id, stamp);
    }
  }

  if (!seeded) await saveSentNotification(userId, SEED_TYPE, 0);
}

export const runGradeNotifierJob = createUserJob('calificaciones', processUser);
