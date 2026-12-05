import { Router } from 'express';
import requireAuth from '../../middleware/auth.js';
import { singleFile, uploadDocument } from '../../middleware/upload.js';
import {
  getTask,
  getTeacherCourseAssignments,
  postTaskFile,
  postTaskText,
  postTeacherAssignmentGrade,
} from './tasks.controller.js';

const router = Router();

router.get('/teacher/courses/:courseId/assignments', requireAuth, getTeacherCourseAssignments);
router.post(
  '/teacher/courses/:courseId/assignments/:assignmentId/submissions/:userId/grade',
  requireAuth,
  postTeacherAssignmentGrade
);
router.get('/tasks/:taskId', requireAuth, getTask);
router.post('/tasks/submit-text', requireAuth, postTaskText);
router.post('/tasks/submit-file', requireAuth, singleFile(uploadDocument, 'file'), postTaskFile);

export default router;
