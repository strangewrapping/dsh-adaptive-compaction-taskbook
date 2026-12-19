function sc_dev_full_range(startIdx, endIdx, tag)
%SC_DEV_FULL_RANGE Run P02..P08 Sdev guardrails for base-pass candidates [startIdx,endIdx].
here = fileparts(mfilename('fullpath'));
outDir = fullfile(here, 'results');
base = readtable(fullfile(outDir, 'c_dev_base_summary.csv'), 'TextType', 'string');
cands = sc_build_candidates();
passIds = base.id(base.basePass == 1);
assert(startIdx >= 1 && endIdx <= numel(passIds) && startIdx <= endIdx);
model = sc_model(); seeds = [733452679, 581152331, 1544655489, 3329710623];
pIds = {'P02','P03','P04','P05','P06','P07','P08'};
[items, rOff] = sc_make_suite(model, pIds, seeds);
detail = {}; summary = {}; t0 = tic;
for ii = startIdx:endIdx
  id = char(passIds(ii));
  ci = find(cellfun(@(x) strcmp(x.id, id), cands), 1);
  c = cands{ci};
  rC = sc_eval_items(items, c.p);
  okAll = true;
  worstSmallSummary = 0; worstHighCost = 0; worstHighIntMargin = -Inf;
  worstRetMin = Inf; worstRetMax = -Inf;
  for si = 1:2
    if si == 1, sc = 'small_mixed'; else, sc = 'high_demand'; end
    for pi = 1:numel(pIds)
      idx = find(strcmp({items.scenario}, sc) & strcmp({items.pid}, pIds{pi}));
      s = sc_guard_summary(rOff(idx), rC(idx));
      if si == 1
        ok = s.summaryOK; worstSmallSummary = max(worstSmallSummary, s.summaryRatio);
      else
        ok = s.costOK && s.interruptOK && s.retentionOK && s.thresholdOK;
        worstHighCost = max(worstHighCost, s.costRatio);
        worstHighIntMargin = max(worstHighIntMargin, s.candInterruptRatio - s.offInterruptRatio);
        worstRetMin = min(worstRetMin, s.minHighRetention);
        worstRetMax = max(worstRetMax, s.maxHighRetention);
      end
      okAll = okAll && ok;
      detail{end+1,1} = struct('id',id,'family',c.family,'fingerprint',c.fingerprint, ...
        'scenario',sc,'pid',char(pIds{pi}),'costRatio',s.costRatio,'activeRatio',s.activeRatio, ...
        'summaryRatio',s.summaryRatio,'summaryOK',s.summaryOK,'costOK',s.costOK, ...
        'offInterruptRatio',s.offInterruptRatio,'candInterruptRatio',s.candInterruptRatio, ...
        'interruptOK',s.interruptOK,'minHighRetention',s.minHighRetention, ...
        'maxHighRetention',s.maxHighRetention,'highPoints',s.highPoints, ...
        'retentionOK',s.retentionOK,'thresholdOK',s.thresholdOK); %#ok<AGROW>
    end
  end
  summary{end+1,1} = struct('id',id,'family',c.family,'fingerprint',c.fingerprint, ...
    'basePass',true,'newPerturbPass',okAll,'fullSdevPass',okAll, ...
    'worstSmallSummaryRatio',worstSmallSummary,'worstHighCostRatio',worstHighCost, ...
    'worstHighInterruptMargin',worstHighIntMargin,'worstHighRetMin',worstRetMin, ...
    'worstHighRetMax',worstRetMax); %#ok<AGROW>
  if mod(ii-startIdx+1,6)==0 || ii==endIdx
    fprintf('DEV_FULL %s %d/%d elapsed=%.1fs passThis=%d\n',tag,ii-startIdx+1,endIdx-startIdx+1,toc(t0),sum(cellfun(@(x)x.fullSdevPass,summary)));
  end
end
writetable(struct2table([detail{:}]), fullfile(outDir,sprintf('c_dev_full_detail_%s.csv',tag)));
writetable(struct2table([summary{:}]), fullfile(outDir,sprintf('c_dev_full_summary_%s.csv',tag)));
fprintf('DEV_FULL_DONE %s n=%d pass=%d elapsed=%.3f\n',tag,numel(summary),sum(cellfun(@(x)x.fullSdevPass,summary)),toc(t0));
end
