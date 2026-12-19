function st = sc_settle(st, g, W, O, model, p, taskCalls, taskSummaries, valid)
%SC_SETTLE Settlement, capped cooling and optional numeric summary-density guard.
% Guard control state is updated only by valid completed tasks. Invalid tasks
% still settle anomalies under the underlying policy without touching the guard.
if valid
  st.sortedD = local_insert(st.sortedD, g);
  st.validCount = st.validCount + 1;
end
n = numel(st.sortedD); mid = floor(n / 2);
if mod(n, 2) == 1, med = st.sortedD(mid + 1); else, med = (st.sortedD(mid) + st.sortedD(mid + 1)) / 2; end
gmin = max(p.gminAbs, p.windowFloorRatio * W);
ell = max(gmin, p.theta * med);
if valid && g >= ell
  st.eligibleCount = st.eligibleCount + 1; st.eligibleSum = st.eligibleSum + g;
end
if st.eligibleCount > 0
  [targetA, targetR] = sc_quantized(st.eligibleSum / st.eligibleCount, W, p);
elseif st.validCount < p.warmupTasks
  targetA = 550; targetR = 150;
else
  targetA = 400; targetR = 100;
end
prevA = st.alphaTenths; prevR = st.rhoTenths;
newA = local_adjust(prevA, targetA, p.maxAlphaDownTenths, p.deltaUpTenths);
newR = local_adjust(prevR, targetR, p.maxRhoDownTenths, p.deltaUpTenths);

if p.guard.enabled && valid
  % Save old ring entry before overwrite, sliding sum via explicit sum (small W).
  st.guardRingCalls(st.guardPos) = taskCalls;
  st.guardRingSummaries(st.guardPos) = taskSummaries;
  st.guardPos = mod(st.guardPos, p.guard.window) + 1;
  st.guardFilled = min(st.guardFilled + 1, p.guard.window);
  idx = 1:st.guardFilled;
  rc = sum(st.guardRingCalls(idx));
  rs = sum(st.guardRingSummaries(idx));
  if rc > 0, dens = rs / rc; else, dens = 0; end
  if ~st.guardLatch && dens >= p.guard.onDensity
    st.guardLatch = true;
  elseif st.guardLatch && dens <= p.guard.offDensity
    st.guardLatch = false;
  end
  if st.guardLatch
    if any(strcmp(p.guard.mode, {'pause_both', 'pause_alpha'})) && newA < prevA
      newA = prevA;
    end
    if any(strcmp(p.guard.mode, {'pause_both', 'pause_rho'})) && newR < prevR
      newR = prevR;
    end
  end
end
st.alphaTenths = newA; st.rhoTenths = newR;
st.temp = false; st.basis = sprintf('route|%d|%d|%d', W, O, model.H);
end

function out = local_insert(sortedD, value)
pos = find(sortedD <= value, 1, 'last');
if isempty(pos), pos = 0; end
out = [sortedD(1:pos), value, sortedD(pos + 1:end)];
end

function v = local_adjust(v, target, maxDown, deltaUp)
if target >= v + deltaUp
  v = target;
elseif target < v
  v = max(target, v - maxDown);
end
end
