% Summarize exploratory Stage C outputs; writes CSV/JSON/PNG only, no candidate changes.
clear variables;
here = fileparts(mfilename('fullpath')); addpath(fullfile(here, 'lib'));
outDir = fullfile(here, 'results');
d = readtable(fullfile(outDir,'c_dev_base_summary.csv'),'TextType','string');
cost = d.smallCostRatio; active = d.smallActiveRatio;
pareto = false(height(d),1);
for i = 1:height(d)
  dominated = false;
  for j = 1:height(d)
    if j ~= i && cost(j) <= cost(i) && active(j) <= active(i) && (cost(j) < cost(i) || active(j) < active(i))
      dominated = true; break;
    end
  end
  pareto(i) = ~dominated;
end
d.pareto = pareto;
front = d(pareto, {'id','family','fingerprint','xLo','xHi','rhoStartU','rhoGain','deltaUp','guardMode', ...
  'guardWindow','guardOn','guardOff','smallCostRatio','smallActiveRatio','smallSummaryRatio', ...
  'highCostRatio','highInterruptCand','highInterruptOff','basePass','pareto'});
[~,ord] = sort(front.smallCostRatio); front = front(ord,:);
writetable(front,fullfile(outDir,'c_pareto_sdev_base.csv'));

% Plot all candidates, exploratory pareto outline and base-pass markers.
f = figure('Visible','off','Color','w','Position',[80 80 1000 650]); hold on;
fam = {'F1','F2','F3'}; cols = {[0.12 0.45 0.75],[0.45 0.45 0.45],[0.90 0.40 0.10]};
mk = {'o','s','^'}; hs = gobjects(1,3);
for k = 1:3
  m = strcmp(d.family,fam{k});
  hs(k) = scatter(cost(m),active(m),36,mk{k},'MarkerFaceColor',cols{k},'MarkerEdgeColor',cols{k},'MarkerFaceAlpha',0.55);
end
bp = logical(d.basePass);
hbp = scatter(cost(bp),active(bp),90,'o','MarkerEdgeColor',[0 0 0],'LineWidth',1.2);
xline(0.92,'--'); yline(0.90,'--');
text(0.924,0.758,'cost reference 0.92','HorizontalAlignment','left','VerticalAlignment','bottom');
text(0.992,0.902,'active reference 0.90','HorizontalAlignment','right','VerticalAlignment','bottom');
xlabel('small\_mixed paired-seed total cost ratio (candidate/official)');
ylabel('small\_mixed mean active-context ratio (candidate/official)');
title('v0.2 Stage C exploratory, Sdev P01: 576 fingerprints');
legend([hs hbp], [fam, {'P01 base-pass (not full eligibility)'}],'Location','best');
grid on; box on; exportgraphics(f,''+string(fullfile(outDir,'c_pareto_sdev_base.png'))','Resolution',140); close(f);

% X-family ratios relative to official in the SAME model variant.
x = readtable(fullfile(outDir,'c_xfamily_runs.csv'),'TextType','string');
xrows = {}; xids = unique(x.index);
for xi = xids.'
  for sc = ["small_mixed","high_demand"]
    z = x(x.index==xi & x.scenario==sc,:);
    a = z(z.strategy=="official",:); b = z(z.strategy=="v1_adaptive",:); c = z(z.strategy=="F3_057_exploratory",:);
    assert(height(a)==4 && height(b)==4 && height(c)==4);
    rec = struct('xId',a.xId(1),'index',xi,'summaryScale',a.summaryScale(1), ...
      'cacheReadPrice',a.cacheReadPrice(1),'chunkTarget',a.chunkTarget(1), ...
      'demandVariant',a.demandVariant(1),'scenario',sc, ...
      'v1CostRatio',sum(b.totalCost)/sum(a.totalCost),'v1ActiveRatio',sum(b.avgActiveTokens)/sum(a.avgActiveTokens), ...
      'v1SummaryRatio',sum(b.summaries)/sum(a.summaries), ...
      'v1InterruptMargin',sum(b.interruptedTasks)/sum(b.tasks)-sum(a.interruptedTasks)/sum(a.tasks), ...
      'f3CostRatio',sum(c.totalCost)/sum(a.totalCost),'f3ActiveRatio',sum(c.avgActiveTokens)/sum(a.avgActiveTokens), ...
      'f3SummaryRatio',sum(c.summaries)/sum(a.summaries), ...
      'f3InterruptMargin',sum(c.interruptedTasks)/sum(c.tasks)-sum(a.interruptedTasks)/sum(a.tasks), ...
      'v1CostRaw',sum(b.totalCost),'officialCostRaw',sum(a.totalCost));
    xrows{end+1,1} = rec; %#ok<AGROW>
  end
end
xt = struct2table([xrows{:}]); writetable(xt,fullfile(outDir,'c_xfamily_summary.csv'));
range = struct();
for sc = ["small_mixed","high_demand"]
  z = xt(xt.scenario==sc,:);
  for metric = ["v1CostRatio","v1ActiveRatio","v1SummaryRatio","v1InterruptMargin","f3CostRatio","f3ActiveRatio","f3SummaryRatio","f3InterruptMargin"]
    v = z.(metric);
    if sc=="small_mixed", key = "small_"+extractBefore(metric, strlength(metric)-4); else, key="high_"+extractBefore(metric, strlength(metric)-4); end %#ok<NASGU>
    nm = char(sc + "__" + metric);
    range.(nm) = struct('min',min(v),'max',max(v),'mean',mean(v),'count',numel(v));
  end
end
% Cleaner JSON keys without dots: underscore already separates.
fid=fopen(fullfile(outDir,'c_xfamily_ranges.json'),'w'); fwrite(fid,jsonencode(range,'PrettyPrint',true),'char'); fclose(fid);

% Plot X-family cost/active/summary ratios for the two exploratory adaptive strategies.
f = figure('Visible','off','Color','w','Position',[80 80 1180 760]);
for panel = 1:2
  if panel==1, sc="small_mixed"; else, sc="high_demand"; end
  z = xt(xt.scenario==sc,:);
  subplot(2,1,panel); hold on;
  plot(z.index,z.v1CostRatio,'-o','MarkerSize',2,'DisplayName','v1 cost');
  plot(z.index,z.v1ActiveRatio,'-s','MarkerSize',2,'DisplayName','v1 active');
  plot(z.index,z.v1SummaryRatio,'-d','MarkerSize',2,'DisplayName','v1 summaries');
  plot(z.index,z.f3CostRatio,'--','DisplayName','F3-057 cost');
  plot(z.index,z.f3ActiveRatio,'--','DisplayName','F3-057 active');
  plot(z.index,z.f3SummaryRatio,'--','DisplayName','F3-057 summaries');
  yline(1.10,'k:'); text(2,1.105,'1.10 summary guardrail'); grid on; box on;
  ylabel('candidate / official'); title(strrep(sc,'_',' ')+', 81 external-assumption variants (report only)');
  if panel==1, legend('Location','eastoutside'); end
end
xlabel('X variant index (3^4 lexicographic)');
exportgraphics(f,fullfile(outDir,'c_xfamily_sensitivity.png'),'Resolution',140); close(f);

% Machine-readable overall counts and ranges.
basePass = logical(d.basePass);
overall = struct('stage','C-exploratory-summary','candidates',height(d), ...
  'familyCounts',struct('F1',sum(d.family=="F1"),'F2',sum(d.family=="F2"),'F3',sum(d.family=="F3")), ...
  'sdevBasePass',sum(basePass),'sdevFullPass',0,'svalRuns',0,'confirmationCandidates',0, ...
  'paretoPointCount',sum(pareto), ...
  'paretoIds',{d.id(pareto)'}, ...
  'smallCostRatioRange',[min(cost) max(cost)],'smallActiveRatioRange',[min(active) max(active)], ...
  'smallSummaryRatioRange',[min(d.smallSummaryRatio) max(d.smallSummaryRatio)]);
fid=fopen(fullfile(outDir,'c_overall_summary.json'),'w'); fwrite(fid,jsonencode(overall,'PrettyPrint',true),'char'); fclose(fid);
fprintf('SUMMARY candidates=%d basePass=%d pareto=%d Xrows=%d\n',height(d),sum(basePass),sum(pareto),height(xt));
fprintf('PARETO_IDS %s\n',strjoin(cellstr(d.id(pareto)),','));
