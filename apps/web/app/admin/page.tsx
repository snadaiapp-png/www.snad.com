import { revalidatePath } from 'next/cache';
import Editor from '@/components/experience-editor';
import { prisma, withRequestScope } from '@/lib/db';
import { requirePermission } from '@/lib/auth/session';
import { listVersions } from '@/lib/versions';
import { decode, key } from '@/lib/experience';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth/session';
import { getDict } from '@/lib/locale-server';
import DashboardClient from '@/components/admin/dashboard-client';

export const metadata = { title: 'Admin — Dashboard' };

async function publish(raw:string,expected:number) {
  'use server';
  return withRequestScope(async()=>{
    const actor=await requirePermission('admin.platform');
    if(actor.role!=='PLATFORM_ADMIN'||typeof raw!=='string'||raw.length>8000)throw Error('Forbidden');
    const value=JSON.stringify(decode(raw));
    const version=await prisma.$transaction(async tx=>{
      const entity='SiteSetting';
      const last=await tx.entityVersion.findFirst({where:{entity,entityId:key},orderBy:{versionNo:'desc'}});
      if((last?.versionNo??0)!==expected)throw Error('Stale');
      const fields={value,type:'text',updatedBy:actor.id};
      await tx.siteSetting.upsert({where:{key},create:{key,...fields},update:fields});
      await tx.entityVersion.create({data:{entity,entityId:key,versionNo:expected+1,snapshot:value,
        actorId:actor.id,actorName:actor.name,note:'experience-publish'}});
      return expected+1;
    });
    revalidatePath('/');
    revalidatePath('/admin');
    return version;
  });
}

export default async function AdminDashboardPage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  const { d, locale } = await getDict();
  const admin=user.role==='PLATFORM_ADMIN';
  const history=admin?await listVersions('SiteSetting',key,12):[];
  return <>
    {admin&&<Editor d={d} ar={locale==='ar'} publish={publish}
      history={history.map(({versionNo,snapshot})=>({versionNo,snapshot}))}/>}
    <DashboardClient d={d} locale={locale} isSuper={admin}/>
  </>;
}
