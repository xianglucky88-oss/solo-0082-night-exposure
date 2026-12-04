function asDecisionMap(value, role) {
  if (value === null || value === undefined) return new Map();
  if (value instanceof Map) return value;
  if (typeof value === 'object') return new Map(Object.entries(value));
  throw Error(`无法读取${role}资格设置`);
}

export function roleSettings(settings = {}) {
  const groundConfig = settings.ground && typeof settings.ground === 'object' ? settings.ground : {};
  const skyConfig = settings.sky && typeof settings.sky === 'object' && !(settings.sky instanceof Map) ? settings.sky : {};
  return {
    sky: asDecisionMap(
      settings.skyRoles ?? settings.skyOverrides ?? settings.skyQualifications ??
        (settings.sky instanceof Map ? settings.sky : settings.skyEligibility) ?? skyConfig.roles ?? skyConfig,
      '天空'
    ),
    ground: asDecisionMap(
      settings.groundRoles ?? settings.groundOverrides ?? settings.groundQualifications ??
        settings.groundEligibility ?? groundConfig.roles ?? groundConfig,
      '地景'
    )
  };
}

export function roleDecision(map, id, role) {
  const value = map.get(id);
  if (value === null || value === undefined || value === 'auto' || value === 'default') return null;
  if (value === true || value === 'include' || value === 'keep' || value === 'yes') return true;
  if (value === false || value === 'exclude' || value === 'skip' || value === 'no') return false;
  throw Error(`曝光 ${id} 的${role}资格只能是自动、纳入或排除`);
}

function resolveRole(row, decision, role) {
  // 旧的整张曝光开关作用于天空与地景两侧；手动整帧排除优先级最高。
  if (row.override === false) {
    return { included: false, decision: 'exclude', manual: 'whole', reason: 'whole-excluded' };
  }
  if (decision === false) {
    return { included: false, decision: 'exclude', manual: role, reason: `${role}-excluded` };
  }
  if (row.override === true) {
    return { included: true, decision: 'include', manual: 'whole', reason: 'whole-kept' };
  }
  if (decision === true) {
    return { included: true, decision: 'include', manual: role, reason: `${role}-included` };
  }
  // 天空继续执行完整质量裁决；地景只豁免“天空过亮”门槛，饱和面积和无参考样点仍排除。
  const automatic = role === 'ground'
    ? row.issue === null || row.issue === 'bright-sky'
    : row.issue === null;
  return { included: automatic, decision: 'auto', manual: null, reason: row.issue ?? 'quality-ok' };
}

export function resolveRoleVerdicts(verdict, settings = {}) {
  const maps = roleSettings(settings);
  return verdict.map(row => ({
    ...row,
    skyRole: resolveRole(row, roleDecision(maps.sky, row.id, '天空'), 'sky'),
    groundRole: resolveRole(row, roleDecision(maps.ground, row.id, '地景'), 'ground')
  }));
}
