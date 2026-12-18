import {
  WEEKLY_REPORT_LIMITS,
  type WeeklyReportOptionsDto,
} from '@deeri/shared';
import { useState } from 'react';
import type { Result } from '../../../../common/result';
import { SelectField } from '../../../shared/ui/SelectField';
import { tabId, tabPanelId, Tabs, type TabItem } from '../../../shared/ui/Tabs';
import { AutoCollectionTab, type AutoCollectionCopy } from '../collections/AutoCollectionTab';
import { LoadGuard } from '../welfare/parts';
import { WEEKLY_REPORT_SLACK_COPY } from '../welfare/slack-copy';
import { SlackTokenTab, type SlackTokenSource } from '../welfare/SlackTokenTab';
import { UNDECIDED_LABEL } from './compile-model';
import { OptionTab, type NamedOption } from './OptionTab';
import { useWeeklyLoad, useWeeklyRequest } from './weekly-context';
import '../welfare/welfare.css';
import './weekly-report.css';

interface ProjectOption extends NamedOption {
  kindId: string | null;
}

const PROJECTS_NOTE = '작성 화면의 목록과 엑셀 시트가 이 순서대로 나옵니다.';
const PROJECTS_EMPTY = '아직 없습니다. 없으면 팀원이 이름을 직접 입력합니다.';
const KINDS_EMPTY = '아직 없습니다. 통합 시트를 나눌 구분을 추가해 주세요.';
const NO_KINDS_HINT = '고를 구분이 없습니다. 「업무 구분」에서 먼저 추가해 주세요. 지금은 비워 두어도 됩니다.';
const PROJECT_KIND_HINT = '통합 정리에서만 쓰고, 주마다 바꿀 수 있습니다. 팀원의 작성 화면에는 나오지 않습니다.';
const KINDS_NOTE =
  '통합 시트에 이 순서대로 나오고, 내용이 없는 구분은 빠집니다. 구분을 지우면 그 구분만 있던 프로젝트는 「구분 미정」이 됩니다.';
const KIND_HINT = '이름은 자유롭게 정합니다. 추가하면 통합 정리와 통합 시트에 바로 나옵니다.';

/** 프로젝트와 업무 구분은 한 번에 받아 오고, 고친 쪽만 저장한다. */
function OptionsPanel({ tab }: { tab: 'projects' | 'kinds' }) {
  const { data, loading, error, reload, setData } = useWeeklyLoad(() => window.deeri.weeklyReport.options());
  const saving = useWeeklyRequest();
  const store = async (call: () => Promise<Result<WeeklyReportOptionsDto>>): Promise<boolean> => {
    const updated = await saving.run(call);
    if (updated) setData(updated);
    return updated !== null;
  };

  return (
    <LoadGuard empty={data === null} loading={loading} error={error} onRetry={reload}>
      {data && tab === 'projects' && (
        <OptionTab<ProjectOption>
          noun="프로젝트"
          nameLabel="프로젝트 이름"
          placeholder="예: 주차 안내"
          addLabel="프로젝트 추가"
          nameMax={WEEKLY_REPORT_LIMITS.projectNameMax}
          itemsMax={WEEKLY_REPORT_LIMITS.projectsMax}
          emptyNote={PROJECTS_EMPTY}
          items={data.projects}
          blank={{ id: null, name: '', kindId: null }}
          metaOf={(project) => `기본 구분 ${data.kinds.find((kind) => kind.id === project.kindId)?.name ?? '없음'}`}
          note={PROJECTS_NOTE}
          removeMessage={(project) => `「${project.name}」을(를) 목록에서 지울까요? 이미 적은 업무는 그대로 남습니다.`}
          saving={saving}
          onSave={(projects) => store(() => window.deeri.weeklyReport.setProjects({ projects: projects.map((project) => ({ ...project })) }))}
          extra={(project, change) => (
            <SelectField
              label="기본 업무 구분"
              value={project.kindId ?? ''}
              options={data.kinds.map(({ id, name }) => ({ value: id, label: name }))}
              onChange={(kindId) => change({ kindId })}
              placeholder={UNDECIDED_LABEL}
              hint={data.kinds.length === 0 ? NO_KINDS_HINT : PROJECT_KIND_HINT}
              disabled={saving.busy || data.kinds.length === 0}
            />
          )}
        />
      )}
      {data && tab === 'kinds' && (
        <OptionTab<NamedOption>
          noun="업무 구분"
          nameLabel="구분 이름"
          placeholder="예: 고객 지원"
          addLabel="구분 추가"
          nameMax={WEEKLY_REPORT_LIMITS.kindNameMax}
          emptyNote={KINDS_EMPTY}
          items={data.kinds}
          blank={{ id: null, name: '' }}
          note={KINDS_NOTE}
          removeMessage={(kind) => `「${kind.name}」 구분을 지울까요? 이 구분만 있던 프로젝트는 「${UNDECIDED_LABEL}」이 됩니다.`}
          saving={saving}
          onSave={(kinds) => store(() => window.deeri.weeklyReport.setKinds({ kinds: kinds.map((kind) => ({ ...kind })) }))}
          extra={() => <p className="welfare-small">{KIND_HINT}</p>}
        />
      )}
    </LoadGuard>
  );
}

const SLACK_SOURCE: SlackTokenSource = {
  save: (input) => window.deeri.weeklyReport.setSlackToken(input),
  clear: () => window.deeri.weeklyReport.clearSlackToken(),
};

/** 토큰 관리: 취합 알림을 보내는 슬랙 봇. 복후비·자산의 토큰과 따로 저장된다. */
function TokenPanel() {
  const slack = useWeeklyLoad(() => window.deeri.weeklyReport.slack());
  return <SlackTokenTab slack={slack} source={SLACK_SOURCE} copy={WEEKLY_REPORT_SLACK_COPY} useSlackRequest={useWeeklyRequest} />;
}

const AUTO_COPY: AutoCollectionCopy = { description: '정한 때마다 그 주의 취합을 요청합니다.' };

/** 취합: 정한 때마다 자동으로 요청한다. */
function CollectPanel() {
  const auto = useWeeklyLoad(() => window.deeri.weeklyReport.autoCollection());
  return (
    <AutoCollectionTab
      auto={auto}
      save={(input) => window.deeri.weeklyReport.saveAutoCollection(input)}
      copy={AUTO_COPY}
      useAutoRequest={useWeeklyRequest}
    />
  );
}

type AdminTab = 'projects' | 'kinds' | 'collect' | 'token';
const TABS: readonly TabItem<AdminTab>[] = [
  { id: 'kinds', label: '업무 구분' },
  { id: 'projects', label: '프로젝트' },
  { id: 'collect', label: '취합' },
  { id: 'token', label: '토큰 관리' },
];

/** 관리자 설정 (주간보고서 관리자): 업무 구분 / 프로젝트 / 취합 / 토큰 관리 */
export function AdminScreen() {
  const [tab, setTab] = useState<AdminTab>('kinds');
  return (
    <div className="stack stack-tight weekly-admin">
      <Tabs label="관리자 설정" tabs={TABS} value={tab} onChange={setTab} />
      <div role="tabpanel" id={tabPanelId(tab)} aria-labelledby={tabId(tab)}>
        {(tab === 'projects' || tab === 'kinds') && <OptionsPanel key={tab} tab={tab} />}
        {tab === 'collect' && <CollectPanel />}
        {tab === 'token' && <TokenPanel />}
      </div>
    </div>
  );
}
