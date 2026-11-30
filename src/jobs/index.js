import cron from 'node-cron';
import { env } from '../config/env.js';
import { runAssignmentReminderJob } from './assignmentReminder.job.js';
import { runForumReminderJob } from './forumReminder.job.js';
import { runGradeNotifierJob } from './gradeNotifier.job.js';

/** Programa las tareas en segundo plano. Se llama una vez al arrancar el servidor. */
export function startJobs() {
  // Foros por cerrar en los que el estudiante no participó.
  cron.schedule(env.forumReminder.cron, () => runForumReminderJob());

  // Tareas por vencer que el estudiante no entregó.
  cron.schedule(env.assignReminder.cron, () => runAssignmentReminderJob());

  // Calificaciones nuevas o modificadas.
  cron.schedule(env.gradeNotifier.cron, () => runGradeNotifierJob());
}
