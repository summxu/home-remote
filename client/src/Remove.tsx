import { useOutletContext, useParams } from 'react-router'
import type { RemoteContext } from './RemoteEditor'
import { DeletePage } from './ui'

export default function Remove() {
  const { remote } = useOutletContext<RemoteContext>()
  const { buttonId } = useParams()
  const back = '/remotes/' + remote.id
  if (buttonId) {
    const button = remote.buttons.find((b) => b.id === buttonId)
    if (!button) throw new Response(null, { status: 404 })
    return (
      <DeletePage title="删除按键" back={back} path={'buttons/' + button.id}>
        确定删除「{remote.name}」的按键「{button.name}
        」吗？关联定时任务也会删除，恢复按键需要重新学习。
      </DeletePage>
    )
  }
  return (
    <DeletePage title="删除遥控器" back={back} path={'remotes/' + remote.id} done="/">
      确定删除「{remote.name}」吗？所有按键和关联定时任务将一并删除，且无法恢复。
    </DeletePage>
  )
}
