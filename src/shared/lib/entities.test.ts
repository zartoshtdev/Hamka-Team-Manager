import { describe, it, expect } from 'vitest';
import { upsertEntity, removeEntity, restoreEntity } from './entity-actions';
import { member, project, task, workspace } from '../../test/fixtures';
import { emptyWorkspace } from './storage';
import {
  liveTasks,
  projectProgress,
  weightedProjectProgress,
  trackedMinutes,
  normalizeSearch,
} from './selectors';
describe('entity rules', () => {
  it('adds real records without mutating the prior state', () => {
    const data = emptyWorkspace();
    const next = upsertEntity(data, 'member', member());
    expect(data.members).toHaveLength(0);
    expect(next.members[0].name).toBe('عضو آزمون');
  });
  it('updates an existing member rather than duplicating it', () => {
    const data = workspace();
    const next = upsertEntity(data, 'member', { ...member(), name: 'نام تازه' });
    expect(next.members).toHaveLength(1);
    expect(next.members[0].name).toBe('نام تازه');
  });
  it('rejects duplicate emails case-insensitively', () => {
    const data = workspace();
    data.members[0].email = 'User@site.test';
    expect(() =>
      upsertEntity(data, 'member', { ...member('m2'), email: 'user@site.test' }),
    ).toThrow('ایمیل');
  });
  it('includes the supervisor in project membership', () => {
    const data = workspace();
    const next = upsertEntity(data, 'project', { ...project(), memberIds: [] });
    expect(next.projects[0].memberIds).toEqual(['m1']);
  });
  it('rejects references to unknown supervisors', () =>
    expect(() =>
      upsertEntity(workspace(), 'project', { ...project(), leadId: 'missing' }),
    ).toThrow());
  it('rejects task assignment outside a project', () => {
    const data = workspace();
    data.members.push(member('m2'));
    expect(() => upsertEntity(data, 'task', { ...task(), assigneeId: 'm2' })).toThrow(
      'اعضای پروژه',
    );
  });
  it('requires an available project', () =>
    expect(() => upsertEntity(workspace(), 'task', { ...task(), projectId: 'missing' })).toThrow());
  it('prevents completion with unfinished prerequisites', () => {
    const data = workspace();
    data.tasks.push(task('t2'));
    expect(() =>
      upsertEntity(data, 'task', { ...task(), status: 'done', dependencies: ['t2'] }),
    ).toThrow('پیش‌نیاز');
  });
  it('allows completion once prerequisites are done', () => {
    const data = workspace();
    data.tasks.push({ ...task('t2'), status: 'done' });
    expect(
      upsertEntity(data, 'task', { ...task(), status: 'done', dependencies: ['t2'] }).tasks[0]
        .status,
    ).toBe('done');
  });
  it('detects a dependency cycle across multiple tasks', () => {
    const data = workspace();
    data.tasks = [
      { ...task('t1'), dependencies: ['t2'] },
      { ...task('t2'), dependencies: ['t3'] },
      task('t3'),
    ];
    expect(() => upsertEntity(data, 'task', { ...task('t3'), dependencies: ['t1'] })).toThrow(
      'چرخه',
    );
  });
  it('rejects a self dependency', () =>
    expect(() => upsertEntity(workspace(), 'task', { ...task(), dependencies: ['t1'] })).toThrow());
  it('blocks dependencies across projects', () => {
    const data = workspace();
    data.projects.push(project('p2'));
    data.tasks.push({ ...task('t2'), projectId: 'p2' });
    expect(() => upsertEntity(data, 'task', { ...task(), dependencies: ['t2'] })).toThrow();
  });
  it('soft-deletes a project while preserving its tasks for restoration', () => {
    const data = removeEntity(workspace(), 'project', 'p1');
    expect(liveTasks(data)).toHaveLength(0);
    expect(data.tasks).toHaveLength(1);
    expect(liveTasks(restoreEntity(data, 'project', 'p1'))).toHaveLength(1);
  });
  it('requires stopping the timer before permanent project deletion', () => {
    const original = workspace();
    original.timer = {
      taskId: 't1',
      startedAt: original.tasks[0].createdAt,
    };

    expect(() =>
      removeEntity(original, 'project', 'p1', true),
    ).toThrow('زمان‌سنج');

    const data = removeEntity(
      { ...original, timer: null },
      'project',
      'p1',
      true,
    );

    expect(data.tasks).toHaveLength(0);
  });
  it('preserves historical assignments after soft-deleting a member', () => {
    const data = removeEntity(workspace(), 'member', 'm1');

    expect(data.members[0].deletedAt).not.toBeNull();
    expect(data.projects[0].leadId).toBe('m1');
    expect(data.projects[0].memberIds).toEqual(['m1']);
    expect(data.tasks[0].assigneeId).toBe('m1');

    const restored = restoreEntity(data, 'member', 'm1');
    expect(restored.members[0].deletedAt).toBeNull();
  });
  it('preserves dependency links during soft deletion and restoration', () => {
    const data = workspace();
    data.tasks.push({ ...task('t2'), dependencies: ['t1'] });

    const removed = removeEntity(data, 'task', 't1');

    expect(removed.tasks[1].dependencies).toEqual(['t1']);

    const restored = restoreEntity(removed, 'task', 't1');

    expect(restored.tasks[0].deletedAt).toBeNull();
    expect(restored.tasks[1].dependencies).toEqual(['t1']);
  });
  it('requires a deleted task parent to be restored first', () => {
    let data = removeEntity(workspace(), 'task', 't1');
    data = removeEntity(data, 'project', 'p1');
    expect(() => restoreEntity(data, 'task', 't1')).toThrow('ابتدا پروژه');
  });
  it('excludes archived projects and tasks from live reports', () => {
    const data = workspace();
    data.projects[0].archived = true;
    expect(liveTasks(data)).toEqual([]);
  });
  it('computes progress and time from actual records', () => {
    const a = task();
    const b = {
      ...task('t2'),
      status: 'done' as const,
      timeEntries: [{ id: 'e1', minutes: 42, note: '', date: '2026-10-28' }],
    };
    expect(projectProgress([a, b])).toBe(50);
    expect(projectProgress([])).toBe(0);
    expect(trackedMinutes([a, b])).toBe(42);
  });
  it('normalizes Arabic and Persian keyboard variations for search', () =>
    expect(normalizeSearch('  كيـف  ')).toBe('کیـف'));
  it('blocks removing a member with assigned tasks from a project', () => {
    const data = workspace();
    expect(() =>
      upsertEntity(data, 'project', { ...project(), leadId: '', memberIds: [] }),
    ).toThrow('مسئول');
  });
  it('blocks archiving a project with an active timer', () => {
    const data = workspace();
    data.timer = { taskId: 't1', startedAt: data.tasks[0].createdAt };
    expect(() => upsertEntity(data, 'project', { ...project(), archived: true })).toThrow(
      'زمان‌سنج',
    );
  });
  it('blocks archiving a timed task until its timer stops', () => {
    const data = workspace();
    data.timer = { taskId: 't1', startedAt: data.tasks[0].createdAt };
    expect(() => upsertEntity(data, 'task', { ...task(), archived: true })).toThrow('زمان‌سنج');
  });
  it('does not move a prerequisite away from dependent tasks', () => {
    const data = workspace();
    data.projects.push(project('p2'));
    data.tasks.push({ ...task('t2'), dependencies: ['t1'] });
    expect(() => upsertEntity(data, 'task', { ...task(), projectId: 'p2' })).toThrow('ارتباط');
  });
  it('rejects restoring a member whose email is now occupied', () => {
    let data = workspace();
    data.members[0].email = 'person@test.dev';
    data = removeEntity(data, 'member', 'm1');
    data.members.push({ ...member('m2'), email: 'person@test.dev' });
    expect(() => restoreEntity(data, 'member', 'm1')).toThrow('تکراری');
  });
});

describe('phase 2 business rules', () => {
  it('calculates weighted progress using estimates', () => {
    const a = {
      ...task('a'),
      status: 'done' as const,
      estimate: 10,
    };

    const b = {
      ...task('b'),
      estimate: 90,
    };

    expect(weightedProjectProgress([a, b])).toBe(10);
  });

  it('returns null when no estimates exist', () => {
    expect(weightedProjectProgress([task()])).toBeNull();
  });

  it('preserves assignment when editing a task after member soft deletion', () => {
    const removed = removeEntity(workspace(), 'member', 'm1');

    const updated = upsertEntity(removed, 'task', {
      ...removed.tasks[0],
      title: 'تسک ویرایش‌شده',
    });

    expect(updated.tasks[0].assigneeId).toBe('m1');
  });

  it('cleans references only after permanent member deletion', () => {
    const removed = removeEntity(workspace(), 'member', 'm1');
    const deleted = removeEntity(removed, 'member', 'm1', true);

    expect(deleted.tasks[0].assigneeId).toBe('');
    expect(deleted.projects[0].memberIds).toEqual([]);
  });

  it('requires deleted prerequisites to be restored first', () => {
    const data = workspace();

    data.tasks.push({
      ...task('t2'),
      dependencies: ['t1'],
    });

    const removed = removeEntity(
      removeEntity(data, 'task', 't1'),
      'task',
      't2',
    );

    expect(() =>
      restoreEntity(removed, 'task', 't2'),
    ).toThrow('پیش‌نیاز');
  });

  it('cleans dependencies after permanent task deletion', () => {
    const data = workspace();

    data.tasks.push({
      ...task('t2'),
      dependencies: ['t1'],
    });

    const result = removeEntity(data, 'task', 't1', true);

    expect(result.tasks[0].dependencies).toEqual([]);
  });

  it('blocks deletion while a related timer is active', () => {
    const data = workspace();

    data.timer = {
      taskId: 't1',
      startedAt: data.tasks[0].createdAt,
    };

    expect(() =>
      removeEntity(data, 'task', 't1'),
    ).toThrow('زمان‌سنج');
  });

  it('preserves project history after soft-deleting a member', () => {
    const removed = removeEntity(workspace(), 'member', 'm1');

    const updated = upsertEntity(removed, 'project', {
      ...removed.projects[0],
      description: 'توضیحات جدید',
    });

    expect(updated.projects[0].leadId).toBe('m1');
    expect(updated.projects[0].memberIds).toEqual(['m1']);
  });
});