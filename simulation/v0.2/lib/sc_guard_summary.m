function s = sc_guard_summary(rOff, rCand)
%SC_GUARD_SUMMARY Signed v0.2 aggregate inequalities for one scenario/perturb cell.
modelW = 1048576; modelO = 256000;
Roff = floor(0.16 * (modelW - modelO)); Rcap = floor(0.20 * (modelW - modelO));
offCost = sum([rOff.totalCost]); candCost = sum([rCand.totalCost]);
offActive = sum([rOff.avgActiveTokens]); candActive = sum([rCand.avgActiveTokens]);
offSum = sum([rOff.summaries]); candSum = sum([rCand.summaries]);
offInt = sum([rOff.interruptedTasks]); candInt = sum([rCand.interruptedTasks]);
offTasks = sum([rOff.tasks]); candTasks = sum([rCand.tasks]);
hp = [rCand.highModeDecisionPoints];
hmin = [rCand.highRetentionMin]; hmax = [rCand.highRetentionMax];
% NaN min/max means no high-tier observation. Require every seed and pooled>=100.
enough = all(hp >= 1) && sum(hp) >= 100;
retentionOK = enough && all(hmin >= Roff) && all(hmax <= Rcap);
thresholdOK = enough && all([rCand.meanHighModeThresholdRatio] >= 727040/modelW);
costRatio = local_ratio(candCost, offCost);
activeRatio = local_ratio(candActive, offActive);
summaryRatio = local_ratio(candSum, offSum);
intCandRatio = local_ratio(candInt, candTasks);
intOffRatio = local_ratio(offInt, offTasks);
s = struct('offCost',offCost,'candCost',candCost,'costRatio',costRatio, ...
  'offActive',offActive,'candActive',candActive,'activeRatio',activeRatio, ...
  'offSummaries',offSum,'candSummaries',candSum,'summaryRatio',summaryRatio, ...
  'offInterrupted',offInt,'candInterrupted',candInt,'offTasks',offTasks,'candTasks',candTasks, ...
  'offInterruptRatio',intOffRatio,'candInterruptRatio',intCandRatio, ...
  'highPoints',sum(hp),'minHighPointsPerSeed',min(hp),'minHighRetention',min(hmin),'maxHighRetention',max(hmax), ...
  'retentionOK',retentionOK,'thresholdOK',thresholdOK);
s.summaryOK = false; s.costOK = false; s.interruptOK = false;
if ~isnan(summaryRatio), s.summaryOK = candSum <= 1.10 * offSum; end
if ~isnan(costRatio), s.costOK = candCost <= 1.05 * offCost; end
if ~isnan(intCandRatio) && ~isnan(intOffRatio), s.interruptOK = candInt * offTasks <= offInt * candTasks; end
if sum(hp)==0, s.minHighRetention = NaN; s.maxHighRetention = NaN; end
end

function v = local_ratio(a, b)
if b == 0
  if a == 0, v = 0; else, v = Inf; end
else
  v = a / b;
end
end
