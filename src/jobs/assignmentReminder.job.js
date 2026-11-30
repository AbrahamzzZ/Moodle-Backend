import { env } from '../config/env.js';
import { ADMIN_TOKEN } from '../moodle/tokens.js';
import { getAssignments } from '../modules/activities/activities.service.js';
import { getUserRoleInCourse } from '../modules/auth/auth.service.js';
import { getUserCourses } from '../modules/courses/courses.service.js';
import {
  getSentNotification,
  saveSentNotification,
  sendPushToUser,
} from '../modules/notifications/notifications.service.js';
import { getUserSubmissionStatuses } from '../modules/tasks/tasks.service.js';
import { cached, createUserJob, formatTimeLeft } from './userJob.js';

/**
 * Recordatorio de tareas que vencen pronto y que el estudiante todavía no entregó.
 * Se avisa una sola vez por tarea (tabla SentNotification, tipo "assign-reminder").
 */
const TYPE = 'assign-reminder';
const REMINDER_WINDOW_SECONDS = env.assignReminder.windowMinutes * 60;

async function processUser(userId, { now, cache }) {
  const courses = await getUserCourses(userId, ADMIN_TOKEN);

  for (const course of courses) {
    const assignments = await cached(cache, `assignments:${course.id}`, () => getAssignments([course.id], ADMIN_TOKEN));

    const expiring = assignments.filter(a => a.duedate > now && a.duedate - now <= REMINDER_WINDOW_SECONDS);
    if (!expiring.length) continue;

    const role = await getUserRoleInCourse(userId, course.id);
    if (role !== 'estudiante') continue;

    const submissions = await getUserSubmissionStatuses(userId, expiring.map(a => a.id));

    for (const assignment of expiring) {
      if (submissions.get(assignment.id) === 'submitted') continue;
      if (await getSentNotification(userId, TYPE, assignment.id)) continue;

      const delivered = await sendPushToUser(userId, {
        title: 'Tarea por vencer',
        body: `La tarea "${assignment.name}" (${course.fullname}) vence en ${formatTimeLeft(assignment.duedate - now)} y aún no la has entregado.`,
        data: { type: TYPE, courseId: course.id, assignId: assignment.id },
      });
      if (!delivered) continue;

      await saveSentNotification(userId, TYPE, assignment.id);
      console.log(`[tareas] Recordatorio enviado a usuario ${userId}, tarea ${assignment.id}`);
    }
  }
}

export const runAssignmentReminderJob = createUserJob('tareas', processUser);
