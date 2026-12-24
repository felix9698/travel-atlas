import { Component, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { Pill } from '../ui/index.ts'
import { t } from './i18n/index.ts'

/** 안쪽이 그리다 죽어도 바깥은 산다. at이 바뀌거나 다시 시도를 누르면 새로 그린다.
 *  쓰던 글은 화면이 아니라 record/session.ts가 들고 있어 함께 사라지지 않는다. */
export class Boundary extends Component<{at?:unknown,fallback:(retry:()=>void)=>ReactNode,onFail?:()=>void,children?:ReactNode},{failed:boolean}> {
  state = {failed:false}
  static getDerivedStateFromError() { return {failed:true} }
  componentDidCatch() { this.props.onFail?.() }
  componentDidUpdate(was:{at?:unknown}) { if (this.state.failed && was.at !== this.props.at) this.retry() }
  retry = () => this.setState({failed:false})
  render() { return this.state.failed ? this.props.fallback(this.retry) : this.props.children }
}
export const Broken = ({title,retry}:{title:string,retry:()=>void}) => <div className="broken" role="alert"><p><b>{title}</b></p><p>{t('broken.kept')}</p>
  <Pill tone="fill" icon={<RefreshCw/>} onClick={retry}>{t('common.retry')}</Pill></div>
